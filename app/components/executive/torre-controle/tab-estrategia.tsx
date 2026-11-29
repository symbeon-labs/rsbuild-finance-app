"use client";

import { formatCurrency } from "@/lib/finance";
import { Metric } from "@/app/components/finance/common";
import type { TorreContext } from "./use-torre-controle";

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
      <div className="torre-section-heading"><div><span>01 / LEITURA DO AMBIENTE</span><h2>Indicadores e sinais disponíveis</h2></div><p>Valores apresentados conforme a cobertura atual das fontes.</p></div>
      <div className="metric-grid torre-metric-grid">
        <Metric
          label="Indicador experimental"
          value={healthScore === null ? "—" : `${healthScore}%`}
          tone={healthScore === null ? "neutral" : healthScore >= 75 ? "positive" : healthScore >= 50 ? "neutral" : "negative"}
          detail={`Faixa provisória: ${rsGuardiaoDiagnosis.status}. Critérios ainda não homologados.`}
          icon="⎈"
        />
        {isHubAcai ? (
          <>
            <Metric
              label="Valor dos pedidos na sessão"
              value={hubAcaiMetrics.totalOrders > 0 ? formatCurrency(hubAcaiMetrics.totalRevenue) : "—"}
              tone="neutral"
              detail={
                hubAcaiMetrics.totalOrders > 0
                  ? `${hubAcaiMetrics.totalBoxes} caixas em ${hubAcaiMetrics.totalOrders} pedidos temporários`
                  : "Nenhum pedido processado nesta sessão"
              }
              icon="💰"
            />
            <Metric
              label="Ocupação estimada da HR"
              value={hubAcaiMetrics.totalOrders > 0 ? `${hubAcaiMetrics.hrOccupancy}%` : "—"}
              tone={hubAcaiMetrics.totalOrders > 0 ? (hubAcaiMetrics.hrOccupancy > 90 ? "negative" : "neutral") : "neutral"}
              detail={
                hubAcaiMetrics.totalOrders > 0
                  ? `${hubAcaiMetrics.totalBoxes} / 350 caixas; capacidade precisa ser validada`
                  : "Sem pedidos para estimar ocupação"
              }
              icon="🚚"
            />
            <Metric
              label="Exposição documental estimada"
              value={formatCurrency(deliveryMetrics.atRiskProtestAmount)}
              tone={proofs.length > 0 ? (deliveryMetrics.atRiskProtestAmount > 0 ? "negative" : "neutral") : "neutral"}
              detail={
                proofs.length > 0
                  ? `${documentaryReviewCount} registro(s) para revisão humana; nenhuma ação externa é executada`
                  : "Sem comprovantes para avaliar exposição"
              }
              icon="🛡"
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
              icon="↗"
            />
            <Metric
              label="Saldo calculado dos registros"
              value={records.length > 0 ? formatCurrency(totals.balance) : "—"}
              tone={records.length > 0 ? (totals.balance >= 0 ? "neutral" : "negative") : "neutral"}
              detail="Posição consolidada multibanco"
              icon="🏦"
            />
            <Metric
              label="Correspondências bancárias"
              value={`${readySettlements} títulos`}
              tone="positive"
              detail="Candidatas à revisão humana; sem envio ao ERP"
              icon="✓"
            />
          </>
        )}
      </div>

      <div className="inline-note torre-experimental-note" style={{ marginTop: "12px" }}>
        {scoreCompositionText}
      </div>
      </section>

          {/* Cockpit Matinal de Ação Imediata (Requisitos Gestão Raquel) */}
          <section className="torre-morning-cockpit" aria-label="Cockpit Matinal de Ação">
            <div className="torre-section-heading">
              <div>
                <span>OPERAÇÃO MATINAL · GESTÃO EXECUTIVA</span>
                <h2>Cockpit de Ação Imediata</h2>
              </div>
              <p>Fila priorizada de intervenções operacionais para sanear o caixa, conciliação e blindagem de entrega do dia.</p>
            </div>
            <div className="torre-cockpit-grid">
              {/* Card 1: Vencimentos a Pagar */}
              <article className="torre-action-card torre-action-card--urgent">
                <div>
                  <div className="torre-action-card-header">
                    <span className="torre-action-card-eyebrow">1. Contas a Pagar</span>
                    <span className="torre-action-card-icon" aria-hidden="true">🔴</span>
                  </div>
                  <div className="torre-action-card-title">
                    {morningCockpit.payableCount > 0
                      ? `${morningCockpit.payableCount} título(s) (${formatCurrency(morningCockpit.payableAmount)})`
                      : "Sem vencimentos pendentes"}
                  </div>
                  <p className="torre-action-card-detail">
                    {morningCockpit.payableCount > 0
                      ? `${morningCockpit.payableCount} título(s) cadastrados no contas a pagar aguardando liquidação e baixa.`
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
                    <span className="torre-action-card-icon" aria-hidden="true">🟢</span>
                  </div>
                  <div className="torre-action-card-title">
                    {readySettlements > 0
                      ? `${readySettlements} correspondência(s)`
                      : "Tudo conciliado"}
                  </div>
                  <p className="torre-action-card-detail">
                    {readySettlements > 0
                      ? `${readySettlements} título(s) identificados e casados com o extrato pelo motor pericial; prontos para homologação.`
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
                    <span className="torre-action-card-icon" aria-hidden="true">⚠️</span>
                  </div>
                  <div className="torre-action-card-title">
                    {deliveryMetrics.atRiskProtestAmount > 0
                      ? formatCurrency(deliveryMetrics.atRiskProtestAmount)
                      : "Risco controlado"}
                  </div>
                  <p className="torre-action-card-detail">
                    {deliveryMetrics.atRiskProtestAmount > 0
                      ? `${documentaryReviewCount} registro(s) sem comprovante assinado ou metadados SEFAZ completos; bloqueia protesto.`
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
            <p className="torre-governance-deck">Leitura executiva das regras de negócio, exposição operacional e proteção patrimonial da organização.</p>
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
              <span className="torre-action-tile-icon" aria-hidden="true">⇄</span>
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
              <span className="torre-action-tile-icon" aria-hidden="true">✓</span>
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
              <span className="torre-action-tile-icon" aria-hidden="true">🛡</span>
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
          <span>PRÓXIMAS DECISÕES</span>
          <h3>Recomendações e diretrizes imediatas</h3>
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
                <div className="eyebrow">ANÁLISE PERICIAL DE DISPONIBILIDADE</div>
                <h2>Termômetro de Liquidez Real de Caixa</h2>
                <p>Segregação patrimonial entre caixa livre para giro diário, reserva estratégica e contas com destinação vinculada por contrato (BNB).</p>
              </div>
              <span className="subtle-tag">SEGURANÇA FINANCEIRA MDS</span>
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
                <div className="torre-liquidity-box-sub">Disponível para pagamentos imediatos de fornecedores e despesas (Itaú, Inter, Caixinha e Safra).</div>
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
                <div className="torre-liquidity-box-sub">Fundo de liquidez e aplicações protegidas para contingências patrimoniais e folha.</div>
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
                <div className="torre-liquidity-box-sub">Destinação restrita aos financiamentos L2P e RRT. Não movimentar para o giro diário.</div>
                <div className="torre-liquidity-badge-locked">
                  <span aria-hidden="true">🔒</span> TRAVA DE CONTRATO (NÃO MEXER)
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
                  <h2>Distribuição de Demanda por Sabor (Curva ABC)</h2>
                  <p>Volumes físicos consolidados a partir das mensagens do WhatsApp.</p>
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
                  <h2>Movimentações por Carteira Bancária</h2>
                  <p>Distribuição dos lançamentos importados por conta financeira.</p>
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
              <h2>Cobertura de metadados de entrega</h2>
              <p>Proporção de registros com metadados de entrega completos; autenticidade não verificada.</p>
            </div>
            <span className="subtle-tag">SEFAZ / CANHOTOS</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "12px" }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                <span style={{ color: "var(--green)", fontWeight: 600 }}>✓ Metadados de entrega completos</span>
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
                {deliveryMetrics.provenCount} de {deliveryMetrics.totalInvoices} registros com metadados completos; arquivos não autenticados.
              </span>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                <span style={{ color: "var(--red)", fontWeight: 600 }}>⛔ Valor sem metadados completos de entrega</span>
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
                {incompleteEvidenceCount} registro(s) sem metadados completos; revisar antes de qualquer decisão operacional.
              </span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
