"use client";

import { formatCurrency } from "@/lib/finance";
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
    isHubAcai,
    orders,
    hubAcaiMetrics,
    records,
    titles,
    readySettlements,
    evaluations,
    onNavigateToTab
  } = ctx;

  return (
    <>
      <section className="panel" style={{ marginBottom: "24px" }}>
        <div className="panel-heading" style={{ marginBottom: "18px" }}>
          <div>
            <h2>Integrações &amp; exportações</h2>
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

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "16px", marginTop: "16px" }}>
          {isHubAcai ? (
            <div style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "16px", background: "var(--surface)" }}>
              <div className="torre-card-icon"><RsbuildIcon name="logistics" size={22} aria-hidden="true" /></div>
              <strong className="torre-card-title">Pedidos de venda</strong>
              <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 12px" }}>
                {orders.length} pedidos · {hubAcaiMetrics.totalBoxes} caixas
              </p>
              <button className="secondary-button" style={{ fontSize: "12px", width: "100%" }} onClick={() => onNavigateToTab("pedidos-ha")}>
                Revisar pedidos
              </button>
            </div>
          ) : (
            <div style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "16px", background: "var(--surface)" }}>
              <div className="torre-card-icon"><RsbuildIcon name="reconciliation" size={22} aria-hidden="true" /></div>
              <strong className="torre-card-title">Conciliação bancária</strong>
              <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 12px" }}>
                {records.length} lançamento(s) · {titles.length} título(s)
              </p>
              <button className="secondary-button" style={{ fontSize: "12px", width: "100%" }} onClick={() => onNavigateToTab("conciliacao")}>
                Abrir conciliação
              </button>
            </div>
          )}

          <div style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "16px", background: "var(--surface)" }}>
            <div className="torre-card-icon"><RsbuildIcon name="analytics" size={22} aria-hidden="true" /></div>
            <strong className="torre-card-title">Resultado de Caixa</strong>
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 12px" }}>
              Entradas, saídas e resultado — base de caixa.
            </p>
            <button className="secondary-button" style={{ fontSize: "12px", width: "100%" }} onClick={() => onNavigateToTab("relatorios")}>
              Abrir resultado
            </button>
          </div>

          <div style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "16px", background: "var(--surface)" }}>
            <div className="torre-card-icon"><RsbuildIcon name="approval" size={22} aria-hidden="true" /></div>
            <strong className="torre-card-title">Baixas bancárias</strong>
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 12px" }}>
              {readySettlements} títulos com correspondência pronta.
            </p>
            <button className="secondary-button" style={{ fontSize: "12px", width: "100%" }} onClick={() => onNavigateToTab("baixas")}>
              Revisar baixas
            </button>
          </div>

          <div style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "16px", background: "var(--surface)" }}>
            <div className="torre-card-icon"><RsbuildIcon name="delivery" size={22} aria-hidden="true" /></div>
            <strong className="torre-card-title">Evidências de entrega</strong>
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 12px" }}>
              {evaluations.length} nota(s) auditada(s).
            </p>
            <button className="secondary-button" style={{ fontSize: "12px", width: "100%" }} onClick={() => onNavigateToTab("canhotos")}>
              Revisar canhotos
            </button>
          </div>
        </div>
      </section>

      {/* Revisão de Evidências de Entrega */}
      <section className="panel" style={{ marginBottom: "24px" }}>
        <div className="panel-heading">
          <div>
            <h2>Evidências para revisar</h2>
          </div>
          <button className="secondary-button" onClick={() => onNavigateToTab("canhotos")}>
            Ir para Protocolo de Canhotos →
          </button>
        </div>

        {evaluations.length > 0 ? (
          <div className="table-wrap">
            <table className="sticky-actions">
              <thead>
                <tr>
                  <th>NF-e / Destinatário</th>
                  <th className="align-right">Valor da Nota</th>
                  <th>Estado documental</th>
                  <th>Observação operacional</th>
                  <th>Ação Sugerida</th>
                </tr>
              </thead>
              <tbody>
                {evaluations.map((ev, i) => (
                  <tr key={i}>
                    <td>
                      <strong>NF-{ev.nfeNumber}</strong>
                      <span style={{ display: "block", color: "var(--muted)", fontSize: "12px" }}>{ev.customerName}</span>
                    </td>
                    <td className="align-right font-semibold">{formatCurrency(ev.nfeAmount)}</td>
                    <td>
                      <span
                        className="status-pill"
                        style={{
                          background: "var(--surface-raised)",
                          color: "var(--ink)",
                          border: "1px solid var(--line)",
                          fontWeight: 700
                        }}
                      >
                        {ev.risk === "metadata_complete"
                          ? "Metadados completos · autenticidade pendente"
                          : ev.risk === "priority_review"
                          ? "Revisão prioritária"
                          : "Metadados incompletos · revisar"}
                      </span>
                    </td>
                    <td style={{ fontSize: "12px", color: "var(--muted)", maxWidth: "300px" }}>{ev.reason}</td>
                    <td>
                      {ev.risk === "priority_review" ? (
                        <span style={{ fontSize: "12px", color: "var(--rsbuild-terracotta)", fontWeight: 600 }}>
                          Encaminhar para revisão prioritária
                        </span>
                      ) : ev.risk === "documentary_review" ? (
                        <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>
                          Completar metadados e revisar
                        </span>
                      ) : (
                        <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>
                          Conferir autenticidade da evidência
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            style={{
              padding: "16px",
              textAlign: "center",
              color: "var(--muted)",
              fontSize: "12px",
              border: "1px dashed var(--line)",
              borderRadius: "6px"
            }}
          >
            Nenhuma evidência de entrega pendente de revisão neste workspace.
          </div>
        )}
      </section>
    </>
  );
}
