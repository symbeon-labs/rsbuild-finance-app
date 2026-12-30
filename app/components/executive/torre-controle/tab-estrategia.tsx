"use client";

import { formatCurrency } from "@/lib/finance";
import { Metric } from "@/app/components/finance/common";
import type { TorreContext } from "./use-torre-controle";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";

export function TorreEstrategiaTab({ ctx }: { ctx: TorreContext }) {
  const {
    isHubAcai,
    flavorsBreakdown,
    hubAcaiMetrics,
    deliveryMetrics,
    documentaryReviewCount,
    incompleteEvidenceCount,
    readySettlements,
    proofs,
    liquidityClassification
  } = ctx;

  return (
    <>
      {(isHubAcai || readySettlements > 0) && (
      <section className="torre-overview-section" aria-label="Indicadores disponíveis">
      <div className="torre-section-heading"><div><h2>Indicadores</h2></div><p>Conforme a cobertura das fontes.</p></div>
      <div className="metric-grid torre-metric-grid">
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
            {readySettlements > 0 && (
            <Metric
              label="Correspondências bancárias"
              value={`${readySettlements} títulos`}
              tone="positive"
              detail="Candidatas à revisão; sem envio ao ERP"
              icon={<RsbuildIcon name="approval" size={18} aria-hidden="true" />}
            />
            )}
          </>
        )}
      </div>

      </section>
      )}

          {/* Termômetro de Liquidez Real de Caixa (Requisitos Gestão Raquel / MDS) */}
          <section className="torre-liquidity-panel" aria-label="Termômetro de Liquidez Real">
            <div className="torre-liquidity-header">
              <div>
                <h2>Liquidez do caixa</h2>
                <p>Livre, reserva e vinculado (BNB).</p>
              </div>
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


      {/* Movimentações por conta subiu para o topo da Torre (JX, 29/12/2026); aqui ficam demanda Hub e metadados. */}
      <div className="dashboard-grid" style={{ marginBottom: "24px" }}>
        {isHubAcai && (
        <section className="panel">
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
        </section>
        )}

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
                    width: `${Math.min(100, Math.max(0, Number.isFinite(deliveryMetrics.coverageRate) ? deliveryMetrics.coverageRate : 0))}%`,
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
