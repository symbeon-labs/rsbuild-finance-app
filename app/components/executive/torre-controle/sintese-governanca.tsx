"use client";

import type { TorreContext } from "./use-torre-controle";

/**
 * Síntese de Governança (lapidação JX, 30/12/2026): faixa compacta logo
 * depois da Ação imediata e antes de KPI/Rubi, Juros e abas. Só leitura do
 * cenário e próximas decisões — sem repetir entradas/saldo das contas, sem
 * índice experimental na frente (ele fica recolhido na Controladoria, com
 * pesos provisórios nomeados) e sem atalhos que a Ação imediata já oferece.
 */
export function TorreSinteseGovernanca({ ctx }: { ctx: TorreContext }) {
  const { rsGuardiaoDiagnosis } = ctx;
  return (
    <section
      className="panel torre-governance-summary"
      aria-labelledby="torre-sintese-governanca-titulo"
      style={{ borderLeft: "4px solid var(--rsbuild-terracotta)", padding: "16px 18px" }}
    >
      <div
        className="panel-heading torre-governance-heading"
        style={{ marginBottom: 10, flexWrap: "wrap" }}
      >
        <div className="torre-governance-title-row">
          <span className="torre-governance-spark" aria-hidden="true">✦</span>
          <h2 id="torre-sintese-governanca-titulo" style={{ fontSize: 20 }}>
            Síntese de Governança
          </h2>
        </div>
        <span className="status-pill torre-governance-status">
          {rsGuardiaoDiagnosis.status.toUpperCase()}
        </span>
      </div>

      <div className="torre-governance-narrative" style={{ margin: "0 0 14px", padding: "14px 16px" }}>
        <span className="torre-governance-narrative-label">LEITURA DO CENÁRIO</span>
        <p style={{ fontSize: 14.5, lineHeight: 1.6 }}>{rsGuardiaoDiagnosis.summary}</p>
      </div>

      <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Próximas decisões</h3>
      <ul
        className="torre-recommendations-grid"
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))"
        }}
      >
        {rsGuardiaoDiagnosis.recommendations.map((rec) => (
          <li key={rec.action} className="torre-recommendation-card" style={{ padding: "13px 14px" }}>
            <div className="torre-recommendation-card-head" style={{ flexWrap: "wrap", marginBottom: 7 }}>
              <strong>{rec.action}</strong>
              <span>Prioridade {rec.priority}</span>
            </div>
            <p style={{ fontSize: 13, lineHeight: 1.55 }}>{rec.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
