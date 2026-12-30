"use client";

import { formatCurrency } from "@/lib/finance";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { TorreContext } from "./use-torre-controle";

/** Fila do dia compacta, logo depois das contas (JX, 29/12/2026). */
export function TorreAcaoImediata({ ctx }: { ctx: TorreContext }) {
  const { morningCockpit, readySettlements, deliveryMetrics, onNavigateToTab, opsStats } = ctx;
  const pendingReview = Number.isFinite(opsStats?.pendingReviewCount) ? Math.max(0, Math.round(opsStats!.pendingReviewCount)) : 0;
  const titlesOpen = Number.isFinite(opsStats?.titlesOpenCount) ? Math.max(0, Math.round(opsStats!.titlesOpenCount)) : 0;
  const attention = Number.isFinite(opsStats?.attentionCount) ? Math.max(0, Math.round(opsStats!.attentionCount)) : 0;
  return (
    <>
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
                      : titlesOpen > 0
                        ? `${titlesOpen} título(s) em aberto no registro`
                        : "Sem vencimentos pendentes"}
                  </div>
                  <p className="torre-action-card-detail">
                    {morningCockpit.payableCount > 0
                      ? "Aguardando liquidação e baixa."
                      : titlesOpen > 0
                        ? "Sem vencimento a pagar nesta leitura; títulos abertos seguem no registro."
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
                      ? `${readySettlements} correspondência(s) pronta(s)`
                      : pendingReview > 0
                        ? `${pendingReview} pendente(s) para revisar`
                        : "Tudo conciliado"}
                  </div>
                  <p className="torre-action-card-detail">
                    {readySettlements > 0
                      ? "Prontas para homologação na mesa."
                      : pendingReview > 0
                        ? `${attention} divergência(s) ou sem identificação; nenhuma baixa pronta agora.`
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


    </>
  );
}
