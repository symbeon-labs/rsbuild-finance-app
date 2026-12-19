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
    companyName,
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
          <div className="eyebrow" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span
              style={{
                display: "inline-block",
                width: "7px",
                height: "7px",
                borderRadius: "50%",
                background: "var(--green)"
              }}
            />
            <span>PAINEL DE GOVERNANÇA</span>
          </div>
          <h1>Torre de controle</h1>
          <p>
            Resumo executivo, pendências e auditoria de <strong>{companyName}</strong>.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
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
              className="secondary-button"
              type="button"
              onClick={() => setActiveSubTab("sincronizacao")}
              style={
                omieStatus?.status === "verified"
                  ? { borderColor: "var(--green)", color: "var(--green)", background: "var(--green-soft)" }
                  : undefined
              }
            >
              <RsbuildIcon name="integration" size={16} tone={omieStatus?.status === "verified" ? "accent" : "primary"} aria-hidden="true" />
              <span>
                {omieStatus?.status === "verified"
                  ? "Omie Conectada"
                  : omieStatus?.configured
                  ? "Omie Configurada"
                  : "Configurar Omie ERP"}
              </span>
            </button>
          ) : (
            <button
              className="secondary-button"
              type="button"
              disabled
              aria-disabled="true"
              title="Integração direta com a API do Omie em desenvolvimento — aguardando validação no ambiente QA."
              style={{ opacity: 0.72, cursor: "not-allowed" }}
            >
              <RsbuildIcon name="integration" size={16} tone="muted" aria-hidden="true" />
              <span>API Omie · Em desenvolvimento</span>
            </button>
          )}
        </div>
      </div>

      <div className="torre-section-label"><span>AMBIENTE DE DECISÃO</span><span>Visão consolidada</span></div>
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
          label="Fluxo de Caixa 7/15/30/60d"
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
          <span>Evidências &amp; Integrações ERP</span>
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
            className="torre-command-tab"
            style={{ marginLeft: "auto" }}
          >
            <RsbuildIcon name="control-tower" size={16} tone="secondary" aria-hidden="true" />
            <span>Zona das Sprints</span>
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
