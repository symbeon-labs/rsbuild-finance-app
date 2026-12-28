"use client";

import Image from "next/image";
import { Fragment, useState, useTransition } from "react";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";
import { isOmieProductionReadOnlySlug } from "@/lib/workspace-module-access";
import {
  ALL_NAV_ITEMS,
  EnabledModulesConfig,
  ModuleType,
  NavSection,
  OrganizationId,
  orgHasExecutiveTower
} from "@/app/types/workspace";

interface SidebarProps {
  companyName: string;
  companyLogoUrl: string;
  activeModule: ModuleType;
  section: NavSection;
  enabledModules: EnabledModulesConfig;
  /** Prevents rendering tenant module navigation before server entitlements resolve. */
  modulesReady?: boolean;
  currentOrgId?: OrganizationId;
  /** Portfólio de projetos/sprints é restrito ao workspace de gestão RSBUILD */
  showProjectPortfolio?: boolean;
  /** Sandbox é exibido conforme autorização explícita resolvida no servidor. */
  canAccessSandbox?: boolean;
  /** Caixa de mensagens restrita a owner/admin/operator da RSBUILD. */
  canAccessLeadInbox?: boolean;
  /** Trilha de auditoria e diretório master são exclusivos da identidade da plataforma. */
  canAccessMasterControls?: boolean;
  /** Restricts project collaborators to explicitly granted project work. */
  projectCollaboratorOnly?: boolean;
  /** Consulta Omie. Sem o valor, vale o slug legado do Mundo do Sabor. */
  omieReadOnlyEnabled?: boolean;
  onSelectModule: (module: ModuleType) => void;
  onSelectSection: (section: NavSection) => void;
  onOpenConfig: () => void;
  /** Server action de logout — invalida a sessão Supabase antes de redirecionar */
  onSignOut: () => Promise<void>;
}

export const MODULE_CONFIGS: {
  id: ModuleType;
  label: string;
  shortLabel: string;
  icon: RsbuildIconName;
  title: string;
  menuLabel: string;
}[] = [
  {
    id: "reconciliation",
    label: "Central de Gestão Bancária",
    shortLabel: "Gestão Bancária",
    title: "Central de Gestão Bancária — Entradas, Conciliar e Fechamento",
    menuLabel: "CENTRAL DE GESTÃO BANCÁRIA",
    icon: "reconciliation"
  },
  {
    id: "finance",
    label: "Finanças",
    shortLabel: "Finanças",
    title: "Módulo Financeiro & Livro Caixa",
    menuLabel: "MENU FINANCEIRO",
    icon: "finance"
  },
  {
    id: "logistics",
    label: "Logística",
    shortLabel: "Logística",
    title: "Módulo Logística & Expedição",
    menuLabel: "MENU LOGÍSTICA & EXPEDIÇÃO",
    icon: "logistics"
  },
  {
    id: "audit",
    label: "Governança",
    shortLabel: "Governança",
    title: "Governança e auditoria operacional",
    menuLabel: "GOVERNANÇA",
    icon: "guardian"
  }
];

const NAV_GROUP_ORDER = ["principal", "gestao", "governanca", "comunicacao"] as const;

const NAV_GROUP_LABELS: Record<(typeof NAV_GROUP_ORDER)[number], string> = {
  principal: "Principal",
  gestao: "Gestão",
  governanca: "Governança",
  comunicacao: "Comunicação"
};

export function Sidebar({
  companyName,
  companyLogoUrl,
  activeModule,
  section,
  enabledModules,
  modulesReady = true,
  currentOrgId = "rsbuild",
  showProjectPortfolio = false,
  canAccessSandbox = false,
  canAccessLeadInbox = false,
  canAccessMasterControls = false,
  projectCollaboratorOnly = false,
  omieReadOnlyEnabled,
  onSelectModule,
  onSelectSection,
  onOpenConfig,
  onSignOut
}: SidebarProps) {
  const [isPending, startTransition] = useTransition();
  // Lógica do protótipo Central de Comandos: rail recolhido por padrão,
  // expande no hover/foco (CSS puro). Sem localStorage: fixar aberto vale
  // só nesta sessão e nunca prende a barra aberta no próximo acesso.
  const [collapsed, setCollapsed] = useState(true);
  function toggleCollapsed() {
    setCollapsed((current) => !current);
  }
  const availableModules = modulesReady ? MODULE_CONFIGS.filter((m) => enabledModules[m.id]) : [];
  const currentModuleConfig =
    MODULE_CONFIGS.find((m) => m.id === activeModule) || availableModules[0] || MODULE_CONFIGS[0];
  const isRsbuildWorkspace = currentOrgId === "rsbuild";
  // Celeridade operacional: página inicial é "Início"; Central fica no QA/RSBUILD.
  const homeLabel = isRsbuildWorkspace || currentOrgId.endsWith("_qa") ? "Central" : "Início";
  // Sem Torre orbital no operacional: a mesma seção abre atalhos sóbrios.
  const operationalShortcuts = !isRsbuildWorkspace && !currentOrgId.endsWith("_qa");

  const coreOrder: NavSection[] = [
    "workspace",
    "visao-geral",
    "projetos",
    "sandbox",
    "torre-controle",
    "relatorios",
    "acessos",
    "agentes",
    "auditoria",
    "mensagens"
  ];

  const navItems = ALL_NAV_ITEMS.filter((item) => {
    if (item.id === "workspace") return false; // Início vive fora dos módulos
    if (projectCollaboratorOnly) return item.id === "projetos";
    if (item.id === "projetos" && !showProjectPortfolio) return false;
    // Auditoria e diretório cross-tenant são controles master, não privilégios de workspace.
    if ((item.id === "auditoria" || item.id === "acessos") && !canAccessMasterControls) return false;
    // Caixa de entrada comercial: disponível somente no workspace institucional RSBUILD.
    if (item.id === "mensagens" && (currentOrgId !== "rsbuild" || !canAccessLeadInbox)) return false;
    // Governança de agentes de IA é exclusiva do plano de controle RSBUILD
    if (item.id === "agentes" && currentOrgId !== "rsbuild") return false;
    // A Torre de Controle operacional e o DRE gerencial são de tenants; na RSBUILD a
    // governança vive em Agentes & IA, Auditoria e Acessos
    if ((item.id === "torre-controle" || item.id === "relatorios") && currentOrgId === "rsbuild") return false;
    // Ferramentas de comunicação interna (feedback e avisos da Rubi)
    // são exclusivas da equipe RSBUILD — organizações clientes usam a Rubi para enviar feedback
    if ((item.id === "feedback" || item.id === "notificacoes") && currentOrgId !== "rsbuild") return false;
    // Sandbox só aparece para usuários com acesso confirmado pelo servidor
    if (item.id === "sandbox" && !canAccessSandbox) return false;
    if (item.id === "integracao-omie" && !(omieReadOnlyEnabled ?? isOmieProductionReadOnlySlug(currentOrgId))) return false;
    if (item.module === "all") return true;
    if (!modulesReady) return false;
    // Verifica se o módulo do item está contratado
    if (!enabledModules[item.module]) return false;
    return item.module === activeModule;
  }).sort((a, b) => {
    if (isRsbuildWorkspace) {
      const groupRank = (item: (typeof ALL_NAV_ITEMS)[number]) =>
        item.group ? NAV_GROUP_ORDER.indexOf(item.group) : NAV_GROUP_ORDER.length;
      const groupDiff = groupRank(a) - groupRank(b);
      if (groupDiff !== 0) return groupDiff;
    }
    const aIndex = coreOrder.indexOf(a.id);
    const bIndex = coreOrder.indexOf(b.id);
    if (aIndex === -1 && bIndex === -1) return 0;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  return (
    <aside className={collapsed ? "sidebar sidebar-collapsed" : "sidebar"}>
      <button
        type="button"
        className="sidebar-toggle"
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Fixar menu aberto" : "Recolher menu para ícones"}
        aria-expanded={!collapsed}
        title={collapsed ? "Fixar menu aberto" : "Recolher menu — só ícones, expande no hover"}
      >
        {collapsed ? "›" : "‹"}
      </button>
      <div className="brand-header">
        <div
          className="brand-logo-card"
          style={{
            width: "100%",
            height: currentOrgId === "rsbuild" ? "64px" : "auto",
            aspectRatio: currentOrgId === "rsbuild" ? undefined : "3 / 1",
            minHeight: 0,
            minWidth: 0,
            overflow: "hidden",
            padding: currentOrgId === "rsbuild" ? undefined : 0,
            background: currentOrgId === "rsbuild" ? undefined : "#ffffff",
            border: currentOrgId === "rsbuild" ? undefined : "1px solid var(--line)",
            borderRadius: currentOrgId === "rsbuild" ? undefined : "8px",
            boxShadow: currentOrgId === "rsbuild" ? undefined : "none",
            boxSizing: "border-box"
          }}
        >
          {companyLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={companyLogoUrl}
              alt={companyName}
              className="brand-logo-img"
              onError={(event) => {
                const fallback = currentOrgId === "hub_acai" || currentOrgId === "hub_acai_qa"
                  ? "/brand-assets/hub-acai-banner.webp"
                  : currentOrgId === "mundo_sabor" || currentOrgId === "mundo_sabor_qa"
                    ? "/brand-assets/mundo-sabor-banner.webp"
                    : "/brand/rsbuild-logo-primary.svg";
                const image = event.currentTarget;
                if (!image.src.endsWith(fallback)) image.src = fallback;
                else image.style.visibility = "hidden";
              }}
              style={{
                display: "block",
                width: "100%",
                height: currentOrgId === "rsbuild" ? "48px" : "auto",
                maxWidth: "100%",
                maxHeight: currentOrgId === "rsbuild" ? "100%" : "none",
                objectFit: "contain",
                padding: 0,
                objectPosition: "center",
                transform: undefined,
                flex: "0 1 auto"
              }}
            />
          ) : (
            <Image
              src="/brand/rsbuild-logo-primary.svg"
              alt="RSBUILD Inovação Corporativa"
              width={200}
              height={64}
              priority
              className="brand-logo-img"
              style={{ display: "block", width: "100%", height: "48px", maxWidth: "100%", objectFit: "contain" }}
            />
          )}
        </div>
        <div className="brand-tagline">
          <span title={companyName}>
            {companyName.length > 18 ? companyName.slice(0, 18) + "…" : companyName.toUpperCase()}
          </span>
          <b>OS</b>
        </div>
      </div>

      <button
        type="button"
        className={section === "workspace" ? "nav-item active" : "nav-item"}
        aria-current={section === "workspace" ? "page" : undefined}
        onClick={() => onSelectSection("workspace")}
        title={`${homeLabel} — buscar recurso`}
        aria-label={homeLabel}
        style={{ marginBottom: 12 }}
      >
        <span className="nav-icon"><RsbuildIcon name="control-tower" size={19} tone={section === "workspace" ? "accent" : "secondary"} /></span>
        <span className="sidebar-label-text" style={{ flex: 1 }}>{homeLabel}</span>
      </button>

      {/* Seletor Dinâmico de Módulos (Finanças · Reconciliação · Logística · Auditoria) —
          na RSBUILD o plano de controle não usa módulos de tenant */}
      {!isRsbuildWorkspace && availableModules.length > 1 ? (
        <div
          className="module-switcher-container"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            width: "100%",
            boxSizing: "border-box"
          }}
        >
          {availableModules.map((mod) => {
            const isActive = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                className={isActive ? "module-tab active" : "module-tab"}
                onClick={() => onSelectModule(mod.id)}
                title={mod.title}
                style={{
                  height: "34px",
                  padding: "0 10px",
                  fontSize: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.5px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  gap: "8px",
                  width: "100%",
                  boxSizing: "border-box"
                }}
              >
                <RsbuildIcon name={mod.icon} size={16} tone={isActive ? "accent" : "secondary"} />
                <span className="sidebar-label-text" style={{ flex: 1, textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {mod.shortLabel || mod.label}
                </span>
                {isActive && (
                  <span
                    style={{
                      width: "6px",
                      height: "6px",
                      borderRadius: "50%",
                      backgroundColor: "#ffffff",
                      opacity: 0.9,
                      flexShrink: 0
                    }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      ) : !isRsbuildWorkspace && availableModules.length === 1 ? (
        <div className="module-badge-single">
          <RsbuildIcon name={availableModules[0].icon} size={18} tone="secondary" />
          <span className="sidebar-label-text">MÓDULO {availableModules[0].label.toUpperCase()}</span>
        </div>
      ) : null}

      {!isRsbuildWorkspace && modulesReady && enabledModules[activeModule] && <div className="workspace-label">
        {currentModuleConfig.menuLabel}
      </div>}

      <nav className="nav-list" aria-label="Navegação principal" tabIndex={0}>
        {navItems.map((item, index) => {
          const showGroupLabel =
            isRsbuildWorkspace &&
            item.group &&
            item.group !== navItems[index - 1]?.group;
          return (
            <Fragment key={item.id}>
              {showGroupLabel && (
                <div className="nav-group-label">{NAV_GROUP_LABELS[item.group!]}</div>
              )}
              <button
                type="button"
                className={section === item.id ? "nav-item active" : "nav-item"}
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => onSelectSection(item.id)}
                title={operationalShortcuts && item.id === "torre-controle" ? "Atalhos operacionais" : item.label}
                aria-label={operationalShortcuts && item.id === "torre-controle" ? "Atalhos" : item.label}
              >
                <span className="nav-icon"><RsbuildIcon name={operationalShortcuts && item.id === "torre-controle" ? "shortcuts" : item.icon} size={19} tone={section === item.id ? "accent" : "secondary"} /></span>
                <span className="sidebar-label-text" style={{ flex: 1 }}>{operationalShortcuts && item.id === "torre-controle" ? "Atalhos" : item.label}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>

      <div className="sidebar-bottom">
        <a
          href="/institucional"
          target="_blank"
          rel="noopener noreferrer"
          className="sidebar-inst-link"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            fontSize: "12px",
            fontWeight: 600,
            color: "var(--rsbuild-warm-beige, #D9CCB5)",
            background: "rgba(255, 255, 255, 0.05)",
            border: "1px solid rgba(217, 204, 181, 0.16)",
            borderRadius: "6px",
            padding: "6px 12px",
            margin: "0 0 10px",
            textDecoration: "none",
            transition: "all 0.18s ease"
          }}
        >
          <span className="sidebar-label-text">Página Institucional RSBUILD</span>
          <span style={{ fontSize: "12px", opacity: 0.8 }}>↗</span>
        </a>
        {!projectCollaboratorOnly && <button
          type="button"
          className="sidebar-user-row"
          onClick={onOpenConfig}
          title="Clique para personalizar empresa e logotipo"
        >
          <div className="connection-dot" />
          <div className="sidebar-label-text">
            <strong>{companyName}</strong>
            <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
              <span>Personalizar workspace</span>
              <span style={{ fontSize: "12px", color: "var(--rsbuild-terracotta)" }}>✎</span>
            </span>
          </div>
        </button>}
        <a href="/account/security" className="sidebar-inst-link" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "var(--rsbuild-warm-beige, #D9CCB5)", background: "rgba(255, 255, 255, 0.035)", border: "1px solid rgba(217, 204, 181, 0.12)", borderRadius: "6px", padding: "8px 12px", margin: "0 0 8px", textDecoration: "none" }}>
          <span aria-hidden="true">⌑</span><span className="sidebar-label-text">Segurança da conta</span>
        </a>
        <button
          className="signout-btn"
          onClick={() => {
            startTransition(async () => {
              await onSignOut();
            });
          }}
          disabled={isPending}
          title="Sair da sessão"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          <span className="sidebar-label-text">Sair</span>
        </button>
      </div>
    </aside>
  );
}
