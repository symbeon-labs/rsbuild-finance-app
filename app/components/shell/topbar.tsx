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
  onOpenTour
}: TopbarProps) {
  const currentLabel = ALL_NAV_ITEMS.find((item) => item.id === section)?.label || "Visão Geral";
  const roleMeta = getRoleMetadata(userRole);

  const displayUserText = userFullName ? userFullName : userEmail;
  const userFullTitle = [userFullName, userRoleTitle, userEmail, roleMeta.description].filter(Boolean).join(" · ");

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 12 ? "Bom dia" : hour >= 12 && hour < 18 ? "Boa tarde" : "Boa noite";
  const firstName = userFullName?.trim().split(/\s+/)[0] || userEmail?.split("@")[0] || "";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="topbar-greeting">
          {greeting}{firstName ? `, ${firstName}` : ""}
        </div>
        <div className="breadcrumb">
          <strong>{companyName}</strong> <span>/</span> {currentLabel}
        </div>
      </div>
      <div className="topbar-right" style={{ position: "relative" }}>
        {/* Badge de Nível de Alçada do Integrante */}
        {userRole && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              background: "var(--surface-raised, rgba(255,255,255,0.06))",
              borderRadius: "4px",
              border: "1px solid var(--line)",
              fontSize: "12px"
            }}
            title={userFullTitle}
          >
            <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--rsbuild-terracotta)" }}>
              {roleMeta.badge}
            </span>
            {displayUserText && (
              <span style={{ color: "var(--muted)", maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {displayUserText}
              </span>
            )}
          </div>
        )}
        {showPeriodSelector && (
          <>
            <span className="period-label">PERÍODO</span>
            <select
              value={period}
              onChange={(e) => onPeriodChange(e.target.value, startDate, endDate)}
              aria-label="Período"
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
          </>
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
          <span>{theme === "dark" ? "Escuro" : "Claro"}</span>
        </button>

        {/* Botão para Reset de Dados da Sessão */}
        <button
          type="button"
          className="reset-session-btn"
          onClick={onResetSession}
          title="Limpar os dados temporários desta sessão; os registros financeiros persistidos não serão alterados"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
          </svg>
          <span>Limpar sessão</span>
        </button>

        <button
          type="button"
          className="workspace-switcher-trigger"
          onClick={onOpenConfig}
          title={`Trocar workspace e consultar módulos disponíveis — ${companyName}`}
          aria-label={`Workspaces e módulos. Workspace atual: ${companyName}. Abrir seletor.`}
          aria-haspopup="dialog"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "9px",
            minHeight: "38px",
            padding: "0 13px",
            marginLeft: "10px",
            borderRadius: "9px",
            padding: "0 13px",
            marginLeft: "10px",
            borderRadius: "9px",
            border: "1px solid rgba(43, 44, 46, 0.15)",
            background: "linear-gradient(135deg, rgba(43, 44, 46, 0.06) 0%, rgba(43, 44, 46, 0.10) 100%)",
            color: "var(--rsbuild-charcoal, #2B2C2E)",
            cursor: "pointer",
            fontSize: "12px",
            fontWeight: 750,
            letterSpacing: "0.02em",
            transition: "all 160ms ease",
            boxShadow: "0 1px 2px rgba(43, 44, 46, 0.08)"
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = "var(--rsbuild-charcoal, #2B2C2E)";
            e.currentTarget.style.background = "linear-gradient(135deg, rgba(43, 44, 46, 0.10) 0%, rgba(43, 44, 46, 0.14) 100%)";
            e.currentTarget.style.transform = "translateY(-1px)";
            e.currentTarget.style.boxShadow = "0 2px 4px rgba(43, 44, 46, 0.12)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = "rgba(43, 44, 46, 0.15)";
            e.currentTarget.style.background = "linear-gradient(135deg, rgba(43, 44, 46, 0.06) 0%, rgba(43, 44, 46, 0.10) 100%)";
            e.currentTarget.style.transform = "translateY(0)";
            e.currentTarget.style.boxShadow = "0 1px 2px rgba(43, 44, 46, 0.08)";
          }}
        >
          <RsbuildIcon name="integration" size={17} tone="primary" aria-hidden="true" />
          <span>WORKSPACES</span>
          <span aria-hidden="true" style={{ fontSize: "13px", lineHeight: 1 }}>⌄</span>
        </button>
      </div>
    </header>
  );
}
