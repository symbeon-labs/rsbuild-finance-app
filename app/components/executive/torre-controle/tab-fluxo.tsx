"use client";

import { formatCurrency } from "@/lib/finance";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { TorreContext } from "./use-torre-controle";

export function TorreFluxoTab({ ctx }: { ctx: TorreContext }) {
  const {
    cashFlowProjection,
    payableTitles,
    receivableTitles,
    onNavigateToTab
  } = ctx;

  return (
    <section className="panel" style={{ marginBottom: "24px" }}>
      <div className="panel-heading">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <RsbuildIcon name="analytics" size={20} aria-hidden="true" />
            <h2>Fluxo projetado 7–60d</h2>
          </div>
          <p>
            Saldo {formatCurrency(cashFlowProjection.currentBalance)} · {receivableTitles.length} a receber · {payableTitles.length} a pagar
          </p>
        </div>
        {cashFlowProjection.hasNegativeBalanceRisk ? (
          <span
            className="status-pill"
            style={{
              background: "var(--red-soft)",
              color: "var(--red)",
              fontWeight: 700
            }}
          >
            Saldo negativo em D+{cashFlowProjection.firstNegativeHorizonDays}
          </span>
        ) : (
          <span
            className="status-pill"
            style={{
              background: "var(--green-soft)",
              color: "var(--green)",
              fontWeight: 700
            }}
          >
            Liquidez preservada
          </span>
        )}
      </div>

      {/* Alerta de Títulos Vencidos (Receber e/ou Pagar) */}
      {(cashFlowProjection.overdueReceivablesCount > 0 || cashFlowProjection.overduePayablesCount > 0) && (
        <div
          style={{
            background: "var(--rsbuild-terracotta-soft)",
            border: "1px solid var(--rsbuild-terracotta)",
            borderRadius: "8px",
            padding: "12px 16px",
            fontSize: "12.5px",
            color: "var(--ink)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
            marginBottom: "16px"
          }}
        >
          <span>
            <strong>Vencidos:</strong>{" "}
            {cashFlowProjection.overdueReceivablesCount > 0 && (
              <>
                <strong>{cashFlowProjection.overdueReceivablesCount} título(s) vencido(s) a receber</strong> (
                <strong>{formatCurrency(cashFlowProjection.overdueReceivables)}</strong>)
              </>
            )}
            {cashFlowProjection.overdueReceivablesCount > 0 && cashFlowProjection.overduePayablesCount > 0 && " e "}
            {cashFlowProjection.overduePayablesCount > 0 && (
              <>
                <strong>{cashFlowProjection.overduePayablesCount} título(s) vencido(s) a pagar</strong> (
                <strong>{formatCurrency(cashFlowProjection.overduePayables)}</strong>)
              </>
            )}{" "}
          </span>
          <button
            type="button"
            className="secondary-button"
            style={{ padding: "4px 10px", fontSize: "12px" }}
            onClick={() => onNavigateToTab("baixas")}
          >
            Ver títulos
          </button>
        </div>
      )}

      {/* Grid dos 4 Horizontes */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
        {cashFlowProjection.horizons.map((h) => (
          <div
            key={h.days}
            style={{
              border: h.negativeAlert ? "2px solid var(--red)" : "1px solid var(--line)",
              borderRadius: "8px",
              padding: "16px",
              background: h.negativeAlert ? "var(--red-soft)" : "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "10px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)" }}>
                D+{h.days} ({h.label})
              </span>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: "4px",
                  background: h.negativeAlert ? "var(--red-soft)" : "var(--green-soft)",
                  color: h.negativeAlert ? "var(--red)" : "var(--green)"
                }}
              >
                {h.negativeAlert ? "DÉFICIT" : "SUPERÁVIT"}
              </span>
            </div>

            <div style={{ fontSize: "12px", color: "var(--muted)", display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Entradas previstas:</span>
                <strong style={{ color: "var(--green)" }}>+{formatCurrency(h.receivablesInWindow)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Saídas (Contas a Pagar):</span>
                <strong style={{ color: h.payablesInWindow > 0 ? "var(--red)" : "var(--muted)" }}>
                  -{formatCurrency(h.payablesInWindow)}
                </strong>
              </div>
            </div>

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: "8px" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "2px" }}>Saldo Projetado:</div>
              <div
                style={{
                  fontSize: "16px",
                  fontWeight: 700,
                  color: h.projectedBalance < 0 ? "var(--red)" : "var(--ink)"
                }}
              >
                {formatCurrency(h.projectedBalance)}
              </div>
              {(cashFlowProjection.overdueReceivables > 0 || cashFlowProjection.overduePayables > 0) && (
                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
                  c/ vencidos: <strong>{formatCurrency(h.projectedBalanceWithOverdue)}</strong>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: "14px", fontSize: "12px", color: "var(--muted)" }}>
        {cashFlowProjection.hasPayablesData ? (
          <>
            Projeção sobre <strong>{payableTitles.length} a pagar</strong> e{" "}
            <strong>{receivableTitles.length} a receber</strong> em aberto.
          </>
        ) : (
          <>
            Sem contas a pagar em aberto — projeção só com recebíveis.
          </>
        )}
      </div>
    </section>
  );
}
