"use client";

import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";
import type { TorreContext } from "./use-torre-controle";
import type { TorreSubTab } from "./types";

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
    activeSubTab,
    setActiveSubTab,
    controllershipSummary,
    documentaryReviewCount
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

      {/* Subseletor Evidente de Comando Executivo */}
      <div className="torre-command-tabs" role="tablist" aria-label="Sub-abas da Torre de Controle">
        <TorreTabButton
          active={activeSubTab === "estrategia"}
          icon="control-tower"
          label="Visão executiva"
          onClick={() => setActiveSubTab("estrategia")}
        />

        <TorreTabButton
          active={activeSubTab === "fluxo"}
          icon="analytics"
          label="Fluxo 7–60d"
          onClick={() => setActiveSubTab("fluxo")}
        />

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "controladoria"}
          onClick={() => setActiveSubTab("controladoria")}
          className={`torre-command-tab${activeSubTab === "controladoria" ? " torre-command-tab--active" : ""}`}
        >
          <RsbuildIcon name="guardian" size={16} tone={activeSubTab === "controladoria" ? "accent" : "secondary"} aria-hidden="true" />
          <span>Controladoria &amp; Trilha</span>
          <span className="torre-command-badge">{controllershipSummary.totalAlerts}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "sincronizacao"}
          onClick={() => setActiveSubTab("sincronizacao")}
          className={`torre-command-tab${activeSubTab === "sincronizacao" ? " torre-command-tab--active" : ""}`}
        >
          <RsbuildIcon name="matching" size={16} tone={activeSubTab === "sincronizacao" ? "accent" : "secondary"} aria-hidden="true" />
          <span>Evidências &amp; ERP</span>
          <span className="torre-command-badge">{documentaryReviewCount}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "dre"}
          onClick={() => setActiveSubTab("dre")}
          className={`torre-command-tab${activeSubTab === "dre" ? " torre-command-tab--active" : ""}`}
        >
          <RsbuildIcon name="analytics" size={16} tone={activeSubTab === "dre" ? "accent" : "secondary"} aria-hidden="true" />
          <span>Resultado de Caixa</span>
        </button>

        {hasSprintZone && (
          <button
            type="button"
            onClick={() => {
              window.location.href = "/?organizationId=0269fe05-0990-41a8-a2c9-a4ca27bd8cac&tab=projetos";
            }}
            className="torre-command-tab torre-command-tab--end"
          >
            <RsbuildIcon name="control-tower" size={16} tone="secondary" aria-hidden="true" />
            <span>Sprints</span>
          </button>
        )}
      </div>
    </>
  );
}

function TorreTabButton({ active, icon, label, onClick }: {
  active: boolean;
  icon: RsbuildIconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`torre-command-tab${active ? " torre-command-tab--active" : ""}`}
    >
      <RsbuildIcon name={icon} size={16} tone={active ? "accent" : "secondary"} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
