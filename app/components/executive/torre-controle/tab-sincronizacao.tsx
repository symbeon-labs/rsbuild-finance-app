"use client";

import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import { OmieIntegrationCard } from "@/app/components/admin/omie-integration-card";
import type { TorreContext } from "./use-torre-controle";

export function TorreSincronizacaoTab({ ctx }: { ctx: TorreContext }) {
  const {
    omieStatus,
    setOmieStatus,
    omieApiSyncAvailable,
    organizationId,
    companyName,
    currentUserEmail,
    isPlatformAdministrator,
    canAdminIntegration,
    onNavigateToTab
  } = ctx;

  return (
    <>
      <section className="panel" style={{ marginBottom: "24px" }}>
        <div className="panel-heading" style={{ marginBottom: "18px" }}>
          <div>
            <h2>Documentos e Omie</h2>
            <p>
              {omieStatus?.status === "verified"
                ? "Omie verificada. Lotes exigem revisão antes da importação."
                : "Conecte a Omie para consultar títulos e preparar baixas."}
            </p>
          </div>
          <span
            style={{
              fontSize: "12px",
              fontWeight: 700,
              padding: "5px 12px",
              borderRadius: "20px",
              background:
                omieStatus?.status === "verified"
                  ? "var(--green-soft)"
                  : omieStatus?.configured
                  ? "var(--rsbuild-terracotta-soft)"
                  : "var(--surface-raised)",
              color:
                omieStatus?.status === "verified"
                  ? "var(--green)"
                  : omieStatus?.configured
                  ? "var(--rsbuild-terracotta)"
                  : "var(--muted)",
              border: "1px solid var(--line)"
            }}
          >
            {!omieApiSyncAvailable
              ? "Em desenvolvimento"
              : omieStatus?.status === "verified"
              ? "Omie verificada"
              : omieStatus?.configured
              ? "Omie configurada"
              : "Omie não conectada"}
          </span>
        </div>

        {organizationId && (
          <div style={{ marginBottom: "24px" }}>
            <OmieIntegrationCard
              organizationId={organizationId}
              organizationName={companyName}
              canAdmin={canAdminIntegration}
              apiSyncAvailable={omieApiSyncAvailable}
              currentUserEmail={currentUserEmail}
              isPlatformAdministrator={isPlatformAdministrator}
              onStatusChange={setOmieStatus}
            />
          </div>
        )}

        <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5, margin: 0 }}>
          Documentos e extratos vivem em Entradas e no Fechamento, em pastas mês → banco. Aqui fica só a fonte Omie: títulos vêm do registro local sincronizado, somente leitura.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <button type="button" className="secondary-button" style={{ minHeight: 44 }} onClick={() => onNavigateToTab("importacoes")}>Abrir Entradas</button>
          <button type="button" className="secondary-button" style={{ minHeight: 44 }} onClick={() => onNavigateToTab("ciclo-mensal")}>Abrir Fechamento</button>
        </div>
      </section>

    </>
  );
}
