"use client";

import { useMemo, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { SeverityFilter } from "./types";
import type { TorreContext } from "./use-torre-controle";

export function TorreControladoriaTab({ ctx }: { ctx: TorreContext }) {
  const { controllershipSummary, onNavigateToTab, healthScore, scoreCompositionText } = ctx;
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");

  const filteredControllershipItems = useMemo(() => {
    if (severityFilter === "all") return controllershipSummary.items;
    return controllershipSummary.items.filter((item) => item.severity === severityFilter);
  }, [controllershipSummary.items, severityFilter]);

  return (
    <section className="panel" style={{ marginBottom: "24px" }}>
      <div className="panel-heading">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <RsbuildIcon name="guardian" size={20} aria-hidden="true" />
            <h2>Controladoria</h2>
          </div>
          <p>Exceções: descontos, alterações, baixas, estornos e alçada.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span
            className="status-pill"
            style={{
              background: controllershipSummary.totalAlerts > 0 ? "var(--rsbuild-terracotta-soft)" : "var(--surface-raised)",
              color: controllershipSummary.totalAlerts > 0 ? "var(--rsbuild-terracotta)" : "var(--ink)",
              fontWeight: 700
            }}
          >
            {controllershipSummary.totalAlerts} ocorrência(s)
          </span>
          <button type="button" className="secondary-button" onClick={() => onNavigateToTab("auditoria")}>
            Abrir trilha
          </button>
        </div>
      </div>

      <details style={{ marginBottom: "16px" }}>
        <summary style={{ cursor: "pointer", minHeight: 44 }}>
          Indicador experimental{healthScore === null ? "" : ` · ${healthScore}%`} — pesos provisórios, não é KPI oficial
        </summary>
        <p role="note" style={{ color: "var(--muted)", fontSize: 13 }}>{scoreCompositionText}</p>
      </details>

      {/* Contadores de exceção: só categoria com ocorrência; zero não vira card grande. */}
      {controllershipSummary.totalAlerts === 0 ? (
        <p role="status" style={{ color: "var(--muted)", fontSize: 13, margin: "0 0 16px" }}>
          Nenhuma exceção registrada — descontos, alterações, baixas/estornos, alçada e divergências zerados nesta leitura.
        </p>
      ) : (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: "10px", marginBottom: "16px" }}>
        {[
          { label: "Descontos concedidos", value: formatCurrency(controllershipSummary.totalDiscountsGranted), detail: `${controllershipSummary.countsByCategory.desconto_abatimento} título(s)`, count: controllershipSummary.countsByCategory.desconto_abatimento, alert: true },
          { label: "Alterações valor/venc.", value: String(controllershipSummary.countsByCategory.alteracao_valor_vencimento), detail: "ajustes registrados", count: controllershipSummary.countsByCategory.alteracao_valor_vencimento, alert: false },
          { label: "Baixas & estornos", value: String(controllershipSummary.countsByCategory.baixa_manual_estorno), detail: "intervenções manuais", count: controllershipSummary.countsByCategory.baixa_manual_estorno, alert: false },
          { label: "Fora de alçada", value: String(controllershipSummary.countsByCategory.fora_de_alcada), detail: "bloqueios preventivos", count: controllershipSummary.countsByCategory.fora_de_alcada, alert: true },
          { label: "Divergências banco/ERP", value: String(controllershipSummary.countsByCategory.divergencia_conciliacao), detail: "inconsistências", count: controllershipSummary.countsByCategory.divergencia_conciliacao, alert: true }
        ].filter((item) => item.count > 0).map((item) => (
          <div key={item.label} style={{ padding: "10px 14px", borderRadius: "6px", background: "var(--surface-raised)", border: "1px solid var(--line)" }}>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{item.label}</div>
            <div style={{ fontSize: "15px", fontWeight: 700, color: item.alert ? "var(--rsbuild-terracotta)" : "var(--ink)", marginTop: "2px" }}>{item.value}</div>
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>{item.detail}</span>
          </div>
        ))}
      </div>
      )}

      {/* Filtro rápido por severidade */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px" }}>
        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--muted)" }}>Filtrar severidade:</span>
        {(
          [
            { id: "all", label: "Todas" },
            { id: "high", label: "Alta" },
            { id: "medium", label: "Média" },
            { id: "info", label: "Info" }
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setSeverityFilter(opt.id)}
            className="secondary-button"
            style={{
              padding: "4px 12px",
              minHeight: 44,
              fontSize: "12px",
              fontWeight: severityFilter === opt.id ? 700 : 500,
              borderColor: severityFilter === opt.id ? "var(--rsbuild-terracotta)" : "var(--line)",
              background: severityFilter === opt.id ? "var(--rsbuild-terracotta-soft)" : "var(--surface)",
              color: severityFilter === opt.id ? "var(--rsbuild-terracotta)" : "var(--ink)"
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Tabela auditada */}
      {filteredControllershipItems.length > 0 ? (
        <div className="table-wrap">
          <table className="sticky-actions" style={{ fontSize: "12px" }}>
            <thead>
              <tr>
                <th>Categoria</th>
                <th>Evento / Descrição</th>
                <th>Responsável</th>
                <th>Data</th>
                <th className="align-right">Impacto Financeiro</th>
                <th>Severidade</th>
              </tr>
            </thead>
            <tbody>
              {filteredControllershipItems.slice(0, 12).map((item) => (
                <tr key={item.id}>
                  <td>
                    <span
                      className="status-pill"
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        background: "var(--surface-raised)",
                        color: "var(--ink)",
                        border: "1px solid var(--line)"
                      }}
                    >
                      {item.categoryLabel}
                    </span>
                  </td>
                  <td>
                    <strong style={{ color: "var(--ink)" }}>{item.title}</strong>
                    {item.justification && (
                      <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginTop: "2px" }}>
                        {item.justification}
                      </span>
                    )}
                  </td>
                  <td style={{ color: "var(--muted)" }}>{item.actorLabel}</td>
                  <td style={{ color: "var(--muted)" }}>
                    {item.occurredAt ? new Date(item.occurredAt).toLocaleDateString("pt-BR") : "—"}
                  </td>
                  <td className="align-right font-semibold">
                    {item.financialImpact !== null ? formatCurrency(item.financialImpact) : "—"}
                  </td>
                  <td>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: "4px",
                        background:
                          item.severity === "high"
                            ? "var(--red-soft)"
                            : item.severity === "medium"
                            ? "var(--rsbuild-terracotta-soft)"
                            : "var(--surface-raised)",
                        color:
                          item.severity === "high"
                            ? "var(--red)"
                            : item.severity === "medium"
                            ? "var(--rsbuild-terracotta)"
                            : "var(--ink)"
                      }}
                    >
                      {item.severity === "high" ? "ALTA" : item.severity === "medium" ? "MÉDIA" : "INFO"}
                    </span>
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
          Nenhuma exceção ou inconformidade operacional encontrada para o filtro selecionado.
        </div>
      )}
    </section>
  );
}
