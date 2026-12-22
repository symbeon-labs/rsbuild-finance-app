"use client";

import { formatCurrency } from "@/lib/finance";
import { Metric } from "@/app/components/finance/common";
import type { TorreContext } from "./use-torre-controle";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";

export function TorreEstrategiaTab({ ctx }: { ctx: TorreContext }) {
  const {
    isHubAcai,
    healthScore,
    scoreCompositionText,
    rsGuardiaoDiagnosis,
    flavorsBreakdown,
    bankDistribution,
    hubAcaiMetrics,
    deliveryMetrics,
    documentaryReviewCount,
    incompleteEvidenceCount,
    records,
    totals,
    readySettlements,
    proofs,
    onNavigateToTab,
    morningCockpit,
    liquidityClassification
  } = ctx;

  return (
    <>
      <section className="torre-overview-section" aria-label="Indicadores disponíveis">
      <div className="torre-section-heading"><div><h2>Indicadores</h2></div><p>Conforme a cobertura das fontes.</p></div>
      <div className="metric-grid torre-metric-grid">
        <Metric
          label="Indicador experimental"
          value={healthScore === null ? "—" : `${healthScore}%`}
          tone={healthScore === null ? "neutral" : healthScore >= 75 ? "positive" : healthScore >= 50 ? "neutral" : "negative"}
          detail={`Faixa provisória: ${rsGuardiaoDiagnosis.status}`}
          icon={<RsbuildIcon name="guardian" size={18} aria-hidden="true" />}
        />
        {isHubAcai ? (
          <>
            <Metric
              label="Valor dos pedidos na sessão"
              value={hubAcaiMetrics.totalOrders > 0 ? formatCurrency(hubAcaiMetrics.totalRevenue) : "—"}
              tone="neutral"
              detail={
                hubAcaiMetrics.totalOrders > 0
                  ? `${hubAcaiMetrics.totalBoxes} caixas · ${hubAcaiMetrics.totalOrders} pedidos`
                  : "Nenhum pedido processado nesta sessão"
              }
              icon={<RsbuildIcon name="finance" size={18} aria-hidden="true" />}
            />
            <Metric
              label="Ocupação estimada da HR"
              value={hubAcaiMetrics.totalOrders > 0 ? `${hubAcaiMetrics.hrOccupancy}%` : "—"}
              tone={hubAcaiMetrics.totalOrders > 0 ? (hubAcaiMetrics.hrOccupancy > 90 ? "negative" : "neutral") : "neutral"}
              detail={
                hubAcaiMetrics.totalOrders > 0
                  ? `${hubAcaiMetrics.totalBoxes} / 350 caixas (a validar)`
                  : "Sem pedidos para estimar ocupação"
              }
              icon={<RsbuildIcon name="logistics" size={18} aria-hidden="true" />}
            />
            <Metric
              label="Exposição documental"
              value={formatCurrency(deliveryMetrics.atRiskProtestAmount)}
              tone={proofs.length > 0 ? (deliveryMetrics.atRiskProtestAmount > 0 ? "negative" : "neutral") : "neutral"}
              detail={
                proofs.length > 0
                  ? `${documentaryReviewCount} registro(s) para revisão`
                  : "Sem comprovantes para avaliar exposição"
              }
              icon={<RsbuildIcon name="guardian" size={18} aria-hidden="true" />}
            />
          </>
        ) : (
          <>
            <Metric
              label="Entradas importadas"
              value={records.length > 0 ? formatCurrency(totals.incoming) : "—"}
              tone="neutral"
              detail={
                records.length > 0
                  ? `${records.filter((r) => r.direction === "entrada").length} crédito(s) no período`
                  : "Nenhum movimento importado"
              }
              icon={<RsbuildIcon name="analytics" size={18} aria-hidden="true" />}
            />
            <Metric
              label="Saldo calculado dos registros"
              value={records.length > 0 ? formatCurrency(totals.balance) : "—"}
              tone={records.length > 0 ? (totals.balance >= 0 ? "neutral" : "negative") : "neutral"}
              detail="Posição consolidada multibanco"
              icon={<RsbuildIcon name="finance" size={18} aria-hidden="true" />}
            />
            <Metric
              label="Correspondências bancárias"
              value={`${readySettlements} títulos`}
              tone="positive"
              detail="Candidatas à revisão; sem envio ao ERP"
              icon={<RsbuildIcon name="approval" size={18} aria-hidden="true" />}
            />
          </>
        )}
      </div>

      <p className="torre-experimental-note" role="note">
        {scoreCompositionText}
      </p>
      </section>

          {/* Cockpit Matinal de Ação Imediata (Requisitos Gestão Raquel) */}
          <section className="torre-morning-cockpit" aria-label="Cockpit Matinal de Ação">
            <div className="torre-section-heading">
              <div>
                <h2>Ação imediata</h2>
              </div>
              <p>Fila priorizada do dia.</p>
            </div>
            <div className="torre-cockpit-grid">
              {/* Card 1: Vencimentos a Pagar */}
              <article className="torre-action-card torre-action-card--urgent">
                <div>
                  <div className="torre-action-card-header">
                    <span className="torre-action-card-eyebrow">1. Contas a Pagar</span>
                    <span className="torre-action-card-icon torre-action-card-icon--alert" aria-hidden="true"><RsbuildIcon name="alert" size={18} /></span>
                  </div>
                  <div className="torre-action-card-title">
                    {morningCockpit.payableCount > 0
                      ? `${morningCockpit.payableCount} título(s) (${formatCurrency(morningCockpit.payableAmount)})`
                      : "Sem vencimentos pendentes"}
                  </div>
                  <p className="torre-action-card-detail">
                    {morningCockpit.payableCount > 0
                      ? "Aguardando liquidação e baixa."
                      : "Nenhum compromisso financeiro pendente na carteira."}
                  </p>
                </div>
                <button
                  type="button"
                  className="torre-action-card-btn"
                  onClick={() => onNavigateToTab("baixas")}
                >
                  <span>Revisar Baixas & Títulos</span>
                  <span aria-hidden="true">→</span>
                </button>
              </article>

              {/* Card 2: Conciliações Prontas */}
              <article className="torre-action-card torre-action-card--ready">
                <div>
                  <div className="torre-action-card-header">
                    <span className="torre-action-card-eyebrow">2. Conciliação ERP</span>
                    <span className="torre-action-card-icon torre-action-card-icon--ok" aria-hidden="true"><RsbuildIcon name="approval" size={18} /></span>
                  </div>
                  <div className="torre-action-card-title">
                    {readySettlements > 0
                      ? `${readySettlements} correspondência(s)`
                      : "Tudo conciliado"}
                  </div>
                  <p className="torre-action-card-detail">
                    {readySettlements > 0
                      ? "Prontas para homologação na mesa."
                      : "Nenhuma correspondência pendente de homologação na mesa."}
                  </p>
                </div>
                <button
                  type="button"
                  className="torre-action-card-btn"
                  onClick={() => onNavigateToTab("conciliacao")}
                >
                  <span>Homologar na Mesa</span>
                  <span aria-hidden="true">→</span>
                </button>
              </article>

              {/* Card 3: Blindagem de Canhotos */}
              <article className="torre-action-card torre-action-card--warning">
                <div>
                  <div className="torre-action-card-header">
                    <span className="torre-action-card-eyebrow">3. Blindagem de Entrega</span>
                    <span className="torre-action-card-icon torre-action-card-icon--warn" aria-hidden="true"><RsbuildIcon name="delivery" size={18} /></span>
                  </div>
                  <div className="torre-action-card-title">
                    {deliveryMetrics.atRiskProtestAmount > 0
                      ? formatCurrency(deliveryMetrics.atRiskProtestAmount)
                      : "Risco controlado"}
                  </div>
                  <p className="torre-action-card-detail">
                    {deliveryMetrics.atRiskProtestAmount > 0
                      ? "Sem comprovante ou metadados completos."
                      : "Nenhum título com risco de execução jurídica ou falta de canhoto."}
                  </p>
                </div>
                <button
                  type="button"
                  className="torre-action-card-btn"
                  onClick={() => onNavigateToTab("canhotos")}
                >
                  <span>Protocolo de Canhotos</span>
                  <span aria-hidden="true">→</span>
                </button>
              </article>
            </div>
          </section>


      {/* Síntese de Governança com ações rápidas */}
      <section
        className="panel torre-governance-summary"
        style={{
          borderLeft: "4px solid var(--rsbuild-terracotta)",
          marginBottom: "24px",
          background: "var(--surface)"
        }}
      >
        <div className="panel-heading torre-governance-heading">
          <div>
            <div className="torre-governance-title-row">
              <span className="torre-governance-spark" aria-hidden="true">✦</span>
              <h2>Síntese de Governança</h2>
            </div>
            
          </div>
          <span
            className="status-pill torre-governance-status"
            style={{
              background:
                healthScore !== null && healthScore >= 75
                  ? "var(--green-soft)"
                  : healthScore !== null && healthScore < 50
                  ? "var(--red-soft)"
                  : "var(--rsbuild-terracotta-soft)",
              color:
                healthScore !== null && healthScore >= 75
                  ? "var(--green)"
                  : healthScore !== null && healthScore < 50
                  ? "var(--red)"
                  : "var(--rsbuild-terracotta)",
              fontWeight: 700
            }}
          >
            {rsGuardiaoDiagnosis.status.toUpperCase()}
          </span>
        </div>

        <div
          className="torre-governance-narrative"
        >
          <span className="torre-governance-narrative-label">LEITURA DO CENÁRIO</span>
          <p>{rsGuardiaoDiagnosis.summary}</p>
        </div>

        <div className="torre-action-grid">
          <button
            type="button"
            className="torre-action-tile torre-action-tile--terracotta"
            onClick={() => onNavigateToTab("conciliacao")}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
              <span className="torre-action-tile-icon" aria-hidden="true"><RsbuildIcon name="reconciliation" size={18} /></span>
              <div>
                <strong style={{ display: "block", fontSize: "13px" }}>Ir para Conciliação</strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                  Conferência multibanco de extratos
                </span>
              </div>
            </div>
            <span className="torre-action-tile-arrow" aria-hidden="true">→</span>
          </button>

          <button
            type="button"
            className="torre-action-tile torre-action-tile--green"
            onClick={() => onNavigateToTab("baixas")}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
              <span className="torre-action-tile-icon" aria-hidden="true"><RsbuildIcon name="approval" size={18} /></span>
              <div>
                <strong style={{ display: "block", fontSize: "13px" }}>Revisar Baixas &amp; Títulos</strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                  {readySettlements} título(s) candidato(s)
                </span>
              </div>
            </div>
            <span className="torre-action-tile-arrow" aria-hidden="true">→</span>
          </button>

          <button
            type="button"
            className="torre-action-tile torre-action-tile--blue"
            onClick={() => onNavigateToTab("canhotos")}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
              <span className="torre-action-tile-icon" aria-hidden="true"><RsbuildIcon name="delivery" size={18} /></span>
              <div>
                <strong style={{ display: "block", fontSize: "13px" }}>Protocolo de Canhotos</strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                  {documentaryReviewCount} evidência(s) registrada(s)
                </span>
              </div>
            </div>
            <span className="torre-action-tile-arrow" aria-hidden="true">→</span>
          </button>
        </div>

        <div className="torre-recommendations-heading">
          <h3>Próximas decisões</h3>
        </div>

        <div className="torre-recommendations-grid">
          {rsGuardiaoDiagnosis.recommendations.map((rec, i) => (
            <div
              key={i}
              className="torre-recommendation-card"
            >
              <div className="torre-recommendation-card-head">
                <strong>{rec.action}</strong>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    padding: "2px 7px",
                    borderRadius: "4px",
                    background:
                      rec.priority === "Alta"
                        ? "var(--red-soft)"
                        : rec.priority === "Média"
                        ? "var(--rsbuild-terracotta-soft)"
                        : "var(--surface-raised)",
                    color:
                      rec.priority === "Alta"
                        ? "var(--red)"
                        : rec.priority === "Média"
                        ? "var(--rsbuild-terracotta)"
                        : "var(--ink)",
                    border: "1px solid var(--line)"
                  }}
                >
                  Prioridade {rec.priority}
                </span>
              </div>
              <p>{rec.detail}</p>
            </div>
          ))}
        </div>
      </section>

          {/* Termômetro de Liquidez Real de Caixa (Requisitos Gestão Raquel / MDS) */}
          <section className="torre-liquidity-panel" aria-label="Termômetro de Liquidez Real">
            <div className="torre-liquidity-header">
              <div>
                <h2>Liquidez do caixa</h2>
                <p>Livre, reserva e vinculado (BNB).</p>
              </div>
            </div>

            {/* Barra visual proporcional de liquidez */}
            <div className="torre-liquidity-bar-container" title="Proporção da liquidez do caixa">
              <div
                className="torre-liquidity-bar-segment torre-liquidity-bar-segment--free"
                style={{ width: `${liquidityClassification.freePercentage}%` }}
                title={`Giro Operacional: ${liquidityClassification.freePercentage}%`}
              />
              <div
                className="torre-liquidity-bar-segment torre-liquidity-bar-segment--reserve"
                style={{ width: `${liquidityClassification.reservePercentage}%` }}
                title={`Reserva Estratégica: ${liquidityClassification.reservePercentage}%`}
              />
              <div
                className="torre-liquidity-bar-segment torre-liquidity-bar-segment--locked"
                style={{ width: `${liquidityClassification.lockedPercentage}%` }}
                title={`Recursos Vinculados (BNB): ${liquidityClassification.lockedPercentage}%`}
              />
            </div>

            {/* 3 caixas informativas com regras de liquidez da Raquel */}
            <div className="torre-liquidity-grid">
              <div className="torre-liquidity-box torre-liquidity-box--free">
                <div className="torre-liquidity-box-header">
                  <span className="torre-liquidity-box-label">
                    <span className="torre-liquidity-box-indicator" aria-hidden="true" />
                    Caixa Livre (Giro Operacional)
                  </span>
                  <span className="subtle-tag" style={{ fontSize: "12px" }}>{liquidityClassification.freePercentage}%</span>
                </div>
                <div className="torre-liquidity-box-val">{formatCurrency(liquidityClassification.operationalFree)}</div>
                <div className="torre-liquidity-box-sub">Giro diário (Itaú, Inter, Caixinha, Safra).</div>
              </div>

              <div className="torre-liquidity-box torre-liquidity-box--reserve">
                <div className="torre-liquidity-box-header">
                  <span className="torre-liquidity-box-label">
                    <span className="torre-liquidity-box-indicator" aria-hidden="true" />
                    Reserva Estratégica (XP)
                  </span>
                  <span className="subtle-tag" style={{ fontSize: "12px" }}>{liquidityClassification.reservePercentage}%</span>
                </div>
                <div className="torre-liquidity-box-val">{formatCurrency(liquidityClassification.strategicReserve)}</div>
                <div className="torre-liquidity-box-sub">Contingências e folha.</div>
              </div>

              <div className="torre-liquidity-box torre-liquidity-box--locked">
                <div className="torre-liquidity-box-header">
                  <span className="torre-liquidity-box-label">
                    <span className="torre-liquidity-box-indicator" aria-hidden="true" />
                    Contas Vinculadas (BNB)
                  </span>
                  <span className="subtle-tag" style={{ fontSize: "12px" }}>{liquidityClassification.lockedPercentage}%</span>
                </div>
                <div className="torre-liquidity-box-val">{formatCurrency(liquidityClassification.lockedFinancing)}</div>
                <div className="torre-liquidity-box-sub">Financiamentos L2P e RRT — fora do giro.</div>
                <div className="torre-liquidity-badge-locked">
                  <RsbuildIcon name="guardian" size={14} aria-hidden="true" /> Vinculado por contrato
                </div>
              </div>
            </div>
          </section>


      {/* Gráficos Estratégicos Cruzados */}
      <div className="dashboard-grid" style={{ marginBottom: "24px" }}>
        <section className="panel">
          {isHubAcai ? (
            <>
              <div className="panel-heading">
                <div>
                  <h2>Demanda por sabor (ABC)</h2>
                </div>
                <span className="subtle-tag">CAIXAS FÍSICAS</span>
              </div>

              {flavorsBreakdown.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
                  {flavorsBreakdown.map((item, idx) => {
                    const total = hubAcaiMetrics.totalBoxes || 1;
                    const percentage = Math.round((item.boxes / total) * 100);
                    return (
                      <div key={idx}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                          <strong>{item.flavor}</strong>
                          <span style={{ color: "var(--muted)" }}>
                            {item.boxes} cx ({percentage}%) · {formatCurrency(item.revenue)}
                          </span>
                        </div>
                        <div style={{ width: "100%", height: "8px", background: "var(--surface-raised)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--line)" }}>
                          <div
                            style={{
                              width: `${percentage}%`,
                              height: "100%",
                              background: idx === 0 ? "var(--rsbuild-terracotta)" : "var(--ink)",
                              borderRadius: "4px",
                              transition: "width 0.4s ease"
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p style={{ color: "var(--muted)", fontSize: "12px" }}>Nenhum pedido processado para gerar a curva de demanda.</p>
              )}
            </>
          ) : (
            <>
              <div className="panel-heading">
                <div>
                  <h2>Movimentações por conta</h2>
                </div>
                <span className="subtle-tag">MULTIBANCO</span>
              </div>

              {bankDistribution.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
                  {bankDistribution.map((item, idx) => {
                    const totalOverall = bankDistribution.reduce((acc, curr) => acc + curr.total, 0) || 1;
                    const percentage = Math.round((item.total / totalOverall) * 100);
                    return (
                      <div key={idx}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                          <strong>{item.bank}</strong>
                          <span style={{ color: "var(--muted)" }}>
                            {item.count} lançamento(s) ({percentage}%) · {formatCurrency(item.total)}
                          </span>
                        </div>
                        <div style={{ width: "100%", height: "8px", background: "var(--surface-raised)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--line)" }}>
                          <div
                            style={{
                              width: `${percentage}%`,
                              height: "100%",
                              background: idx === 0 ? "var(--rsbuild-terracotta)" : "var(--ink)",
                              borderRadius: "4px",
                              transition: "width 0.4s ease"
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p style={{ color: "var(--muted)", fontSize: "12px" }}>Nenhuma movimentação bancária importada para o período.</p>
              )}
            </>
          )}
        </section>

        {/* Cobertura Documental */}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Metadados de entrega</h2>
              <p>Autenticidade não verificada.</p>
            </div>
            <span className="subtle-tag">SEFAZ / CANHOTOS</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "12px" }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                <span className="torre-coverage-ok"><RsbuildIcon name="approval" size={15} aria-hidden="true" /> Metadados completos</span>
                <strong>{formatCurrency(deliveryMetrics.provenAmount)}</strong>
              </div>
              <div style={{ width: "100%", height: "10px", background: "var(--surface-raised)", borderRadius: "5px", overflow: "hidden", border: "1px solid var(--line)" }}>
                <div
                  style={{
                    width: `${deliveryMetrics.coverageRate}%`,
                    height: "100%",
                    background: "var(--green)",
                    borderRadius: "5px"
                  }}
                />
              </div>
              <span style={{ fontSize: "12px", color: "var(--muted)", marginTop: "3px", display: "block" }}>
                {deliveryMetrics.provenCount} de {deliveryMetrics.totalInvoices} registros completos.
              </span>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                <span className="torre-coverage-risk"><RsbuildIcon name="alert" size={15} aria-hidden="true" /> Sem metadados completos</span>
                <strong>{formatCurrency(deliveryMetrics.atRiskProtestAmount)}</strong>
              </div>
              <div style={{ width: "100%", height: "10px", background: "var(--surface-raised)", borderRadius: "5px", overflow: "hidden", border: "1px solid var(--line)" }}>
                <div
                  style={{
                    width: `${deliveryMetrics.totalInvoices > 0 ? Math.round((incompleteEvidenceCount / deliveryMetrics.totalInvoices) * 100) : 0}%`,
                    height: "100%",
                    background: "var(--red)",
                    borderRadius: "5px"
                  }}
                />
              </div>
              <span style={{ fontSize: "12px", color: "var(--muted)", marginTop: "3px", display: "block" }}>
                {incompleteEvidenceCount} registro(s) para revisar.
              </span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
