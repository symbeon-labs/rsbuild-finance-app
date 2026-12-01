"use client";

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
          <div className="eyebrow" style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  display: "inline-block",
                  width: "8px",
                  height: "8px",
                  borderRadius: "50%",
                  background: "var(--green)"
                }}
              />
              <strong>PAINEL DE GOVERNANÇA</strong> · AUDITORIA &amp; CONTROLE OPERACIONAL
            </span>
            <span
              className="status-pill"
              style={{
                background: "var(--surface-raised)",
                color: "var(--ink)",
                border: "1px solid var(--line)",
                fontWeight: 600,
                fontSize: "12px",
                padding: "2px 8px"
              }}
            >
              MÓDULO DE GOVERNANÇA E CONTROLE
            </span>
          </div>
          <h1>Torre de controle</h1>
          <p>
            Acompanhamento operacional do workspace <strong>{companyName}</strong>: organização de dados, identificação de
            inconsistências e acompanhamento de pendências para revisão pelos responsáveis.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            className="secondary-button"
            type="button"
            onClick={() => onNavigateToTab("acessos")}
          >
            👥 Equipe &amp; Identidade
          </button>
          <button className="secondary-button" onClick={handleCopyMemo}>
            {copiedMemo ? "✓ Memorando Copiado!" : "📋 Copiar Síntese Operacional"}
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
              {omieStatus?.status === "verified"
                ? "● Omie Conectada"
                : omieStatus?.configured
                ? "● Omie Configurada"
                : "🔌 Configurar Omie ERP"}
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
              🔒 API Omie · Em desenvolvimento
            </button>
          )}
        </div>
      </div>

      <div className="torre-section-label"><span>AMBIENTE DE DECISÃO</span><span>Visão consolidada do workspace</span></div>
      {/* Subseletor Evidente de Comando Executivo */}
      <div className="torre-command-tabs" role="tablist" aria-label="Sub-abas da Torre de Controle">
        <TorreTabButton
          active={activeSubTab === "estrategia"}
          icon="⎈"
          label="Visão executiva"
          onClick={() => setActiveSubTab("estrategia")}
        />

        <TorreTabButton
          active={activeSubTab === "fluxo"}
          icon="📈"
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
          <span>⚖</span>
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
          <span>⇄</span>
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
          <span>📊</span>
          <span>DRE Gerencial</span>
        </button>

        {hasSprintZone && (
          <button
            type="button"
            onClick={() => {
              window.location.href = "/?organizationId=0269fe05-0990-41a8-a28c-2919691eaf0f&tab=projetos";
            }}
            className="torre-command-tab"
            style={{ marginLeft: "auto" }}
          >
            <span>📊</span>
            <span>Zona das Sprints</span>
          </button>
        )}
      </div>
    </>
  );
}

function TorreTabButton({ active, icon, label, onClick }: {
  active: boolean;
  icon: string;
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
      <span>{icon}</span>
      <span>{label}</span>
    </button>
  );
}
