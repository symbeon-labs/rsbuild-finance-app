"use client";

import { ALL_NAV_ITEMS, NavSection } from "@/app/types/workspace";
import { getRoleMetadata } from "@/lib/permissions";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import { DateField } from "@/app/components/ui/date-field";
import { Icon } from "@/app/components/ui/rs-icon";
import { PwaInstallButton } from "@/app/components/pwa/pwa-install-prompt";

interface TopbarProps {
  companyName: string;
  section: NavSection;
  period: string;
  startDate?: string;
  endDate?: string;
  theme: "sand" | "dark";
  userRole?: string;
  userEmail?: string;
  userFullName?: string;
  userRoleTitle?: string;
  showPeriodSelector?: boolean;
  onPeriodChange: (period: string, startDate?: string, endDate?: string) => void;
  onToggleTheme: () => void;
  onResetSession: () => void;
  onOpenConfig: () => void;
  onOpenTour?: () => void;
  onBackToControl?: () => void;
  /** Nome da página inicial: operacional é "Início"; QA/RSBUILD mantêm "Central". */
  homeLabel?: string;
  /** No operacional a Torre vira Atalhos sóbrios; QA mantém "Torre de controle". */
  torreLabel?: string;
}

export function Topbar({
  companyName,
  section,
  period,
  startDate,
  endDate,
  theme,
  userRole,
  userEmail,
  userFullName,
  userRoleTitle,
  showPeriodSelector = true,
  onPeriodChange,
  onToggleTheme,
  onResetSession,
  onOpenConfig,
  onOpenTour,
  onBackToControl,
  homeLabel = "Central",
  torreLabel
}: TopbarProps) {
  const currentLabel = section === "workspace" ? homeLabel : section === "torre-controle" && torreLabel ? torreLabel : ALL_NAV_ITEMS.find((item) => item.id === section)?.label || "Visão Geral";
  const roleMeta = getRoleMetadata(userRole);

  const displayUserText = userFullName ? userFullName : userEmail;
  const userFullTitle = [userFullName, userRoleTitle, userEmail, roleMeta.description].filter(Boolean).join(" · ");

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 12 ? "Bom dia" : hour >= 12 && hour < 18 ? "Boa tarde" : "Boa noite";
  const firstName = userFullName?.trim().split(/\s+/)[0] || userEmail?.split("@")[0] || "";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="topbar-greeting">{greeting}{firstName ? `, ${firstName}` : ""}!</div>
        <div className="topbar-context">{companyName} <span aria-hidden="true">·</span> {currentLabel}</div>
      </div>
      <div className="topbar-right">
        {/* Badge de Nível de Alçada do Integrante */}
        {userRole && (
          <div className="topbar-role-chip" title={userFullTitle}>
            <span>
              {roleMeta.badge}
            </span>

          </div>
        )}
        {showPeriodSelector && (
          <label className="topbar-period">
            <span className="topbar-period-icon" aria-hidden="true">◷</span>
            <select
              value={period}
              onChange={(e) => onPeriodChange(e.target.value, startDate, endDate)}
              aria-label="Ciclo mensal: período e competência"
              title="Ciclo mensal — atravessa Entradas, Conciliar e Fechamento. Não esconde pendentes da mesa nem limita a importação."
            >
              <option value="all">Todo o histórico</option>
              <option value="current_month">Mês atual</option>
              <option value="last_month">Mês anterior</option>
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="365">Últimos 12 meses</option>
              <option value="year">Este ano</option>
              <option value="custom">Personalizado (De / Até)...</option>
            </select>

            {period === "custom" && (
              <div className="date-range-container">
                <DateField
                  label="Data inicial"
                  value={startDate || ""}
                  onChange={(iso) => onPeriodChange("custom", iso, endDate)}
                />
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>até</span>
                <DateField
                  label="Data final"
                  value={endDate || ""}
                  onChange={(iso) => onPeriodChange("custom", startDate, iso)}
                />
              </div>
            )}
          </label>
        )}

        <div className="topbar-actions" role="group" aria-label="Ações da barra superior">
        {onBackToControl && (
          <button type="button" className="topbar-back-btn" onClick={onBackToControl} title="Voltar à Central de Controle RSBUILD" aria-label="Voltar à Central de Controle RSBUILD">
            <span aria-hidden="true">←</span><span className="topbar-back-label">Central RSBUILD</span>
          </button>
        )}
        {/* Botão Discreto de Instalar Aplicativo (PWA) */}
        <PwaInstallButton />

        {/* Botão de Alternância de Tema */}
        <button
          type="button"
          className="theme-toggle-btn"
          onClick={onToggleTheme}
          aria-pressed={theme === "dark"}
          title={theme === "dark" ? "Tema escuro ativo. Alternar para o tema claro." : "Tema claro ativo. Alternar para o tema escuro."}
          aria-label={theme === "dark" ? "Tema escuro" : "Tema claro"}
        >
          <Icon name={theme === "dark" ? "moon" : "sun"} />
          
        </button>

        {/* Botão para Reset de Dados da Sessão */}
        <button
          type="button"
          className="reset-session-btn"
          onClick={onResetSession}
          aria-label="Limpar sessão" title="Limpar os dados temporários desta sessão; os registros financeiros persistidos não serão alterados"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
          </svg>
          
        </button>

        <button
          type="button"
          className="workspace-switcher-trigger"
          onClick={onOpenConfig}
          title={`Trocar workspace e consultar módulos disponíveis — ${companyName}`}
          aria-label={`Workspaces e módulos. Workspace atual: ${companyName}. Abrir seletor.`}
          aria-haspopup="dialog"
        >
          <RsbuildIcon name="integration" size={16} tone="accent" aria-hidden="true" />
          <span aria-hidden="true" style={{ fontSize: "12px", lineHeight: 1, color: "var(--muted)" }}>⌄</span>
        </button>
        </div>
      </div>
    </header>
  );
}
