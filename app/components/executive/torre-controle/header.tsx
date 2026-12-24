"use client";

import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { TorreContext } from "./use-torre-controle";
import { torreProcessNav } from "@/lib/torre-process-nav";

export function TorreHeader({ ctx, hasSprintZone, onNavigateToTab }: {
  ctx: TorreContext;
  hasSprintZone: boolean;
  onNavigateToTab: (tab: any) => void;
}) {
  const {
    copiedMemo,
    handleCopyMemo,
    omieStatus,
    omieApiSyncAvailable,
    setActiveSubTab,
    controllershipSummary,
    opsStats
  } = ctx;

  return (
    <>
      {/* Cabeçalho Executivo estilo Command Center */}
      <div className="page-heading torre-page-heading">
        <div>
          <div className="eyebrow torre-eyebrow">
            <span className="torre-live-dot" aria-hidden="true" />
            <span>PAINEL DE GOVERNANÇA</span>
          </div>
          <h1>Torre de controle</h1>
          <p>Resumo executivo, pendências e auditoria.</p>
        </div>
        <div className="torre-header-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={() => onNavigateToTab("acessos")}
          >
            <RsbuildIcon name="users" size={16} tone="primary" aria-hidden="true" />
            <span>Equipe &amp; Identidade</span>
          </button>
          <button className="secondary-button" onClick={handleCopyMemo}>
            <RsbuildIcon name={copiedMemo ? "approval" : "document"} size={16} tone={copiedMemo ? "accent" : "primary"} aria-hidden="true" />
            <span>{copiedMemo ? "Síntese copiada" : "Copiar síntese"}</span>
          </button>
          {omieApiSyncAvailable ? (
            <button
              className={`secondary-button torre-icon-button${omieStatus?.status === "verified" ? " torre-icon-button--ok" : ""}`}
              type="button"
              onClick={() => setActiveSubTab("sincronizacao")}
              aria-label={omieStatus?.status === "verified" ? "Omie conectada — abrir integrações" : omieStatus?.configured ? "Omie configurada — abrir integrações" : "Configurar Omie"}
              title={omieStatus?.status === "verified" ? "Omie conectada" : omieStatus?.configured ? "Omie configurada" : "Configurar Omie"}
            >
              <RsbuildIcon name="integration" size={18} tone={omieStatus?.status === "verified" ? "accent" : "primary"} aria-hidden="true" />
            </button>
          ) : (
            <button
              className="secondary-button torre-icon-button"
              type="button"
              disabled
              aria-disabled="true"
              aria-label="API Omie em desenvolvimento"
              title="API Omie em desenvolvimento — aguardando validação em QA."
            >
              <RsbuildIcon name="integration" size={18} tone="muted" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Trilha do processo real: Entradas → Conciliar → Fechamento →
          Auditoria. As abas antigas duplicavam os núcleos do instrumento
          e saíram; cada passo leva à camada onde o humano age, com
          estado da fonte única. */}
      <nav className="torre-command-tabs" aria-label="Processo: Entradas, Conciliar, Fechamento e Auditoria">
        {torreProcessNav(opsStats, controllershipSummary.totalAlerts).map((step, index) => (
          <span key={step.id} style={{ display: "contents" }}>
            {index > 0 && <span aria-hidden="true" className="torre-process-arrow">→</span>}
            <button
              type="button"
              onClick={() => onNavigateToTab(step.target)}
              className={`torre-command-tab${step.attention ? " torre-command-tab--active" : ""}`}
              aria-label={`${step.label}${step.status ? ` — ${step.status}` : " — lendo o registro"}. Abrir.`}
            >
              <RsbuildIcon name={step.icon} size={16} tone={step.attention ? "accent" : "secondary"} aria-hidden="true" />
              <span>{step.label}</span>
              <span className="torre-command-badge">{step.status ?? "lendo…"}</span>
            </button>
          </span>
        ))}

        {hasSprintZone && (
          <button
            type="button"
            onClick={() => onNavigateToTab("projetos")}
            className="torre-command-tab torre-command-tab--end"
          >
            <RsbuildIcon name="control-tower" size={16} tone="secondary" aria-hidden="true" />
            <span>Sprints</span>
          </button>
        )}
      </nav>
    </>
  );
}

