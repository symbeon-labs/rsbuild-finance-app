"use client";

import { useMemo, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import {
  summarizeMonthlyInterest,
  interestMonthIntent,
  monthlyInterestLabel,
  currentMonthInterestLine,
  type ConciliacaoInterestIntent,
  type MonthlyInterestSide,
  type MonthlyInterestTitle
} from "@/lib/monthly-interest";

/**
 * Juros por mês — painel sóbrio na mesa de Conciliação (QA e operacional,
 * mesmo desenho; decisão de JX em 2026-12-29, fora da Torre/Central).
 * Recolhido por padrão: a linha do mês corrente resume, expandir mostra a
 * série. Mês do pagamento, só juros real de título liquidado, recebidos ×
 * pagos separados; presumido fora do total e quebra desconhecida fora da
 * soma, com cobertura nomeada.
 */
export function MonthlyInterestPanel({
  titles,
  onSelectMonth
}: {
  titles: MonthlyInterestTitle[];
  onSelectMonth: (intent: ConciliacaoInterestIntent) => void;
}) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<MonthlyInterestSide>("received");
  const [expanded, setExpanded] = useState(false);
  const summary = useMemo(() => summarizeMonthlyInterest(titles), [titles]);
  const line = useMemo(() => currentMonthInterestLine(titles), [titles]);
  const months = summary[side];
  const visible = months.slice(0, expanded ? 12 : 6);
  const maxInterest = Math.max(0, ...visible.map((m) => m.interest));
  const coverage = summary.coverage[side];

  return (
    <section
      aria-label="Juros por mês"
      className="panel"
      style={{ padding: "10px 14px", marginBottom: 12 }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
          width: "100%", minHeight: 44, padding: 0, border: 0,
          background: "transparent", color: "var(--ink)", textAlign: "left", cursor: "pointer"
        }}
      >
        <strong style={{ fontSize: 13.5 }}>Juros por mês</strong>
        {line ? (
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            Juros recebidos no mês {formatCurrency(line.received)} · pagos {formatCurrency(line.paid)}
          </span>
        ) : summary.coverage.received.interestWithoutDate + summary.coverage.paid.interestWithoutDate > 0 ? (
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            Juros conhecidos sem data de baixa: recebidos {formatCurrency(summary.coverage.received.interestWithoutDateTotal)} · pagos {formatCurrency(summary.coverage.paid.interestWithoutDateTotal)} — ressincronizar o histórico
          </span>
        ) : (
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            mês do pagamento · só juros real de título liquidado
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>
          {open ? "Recolher" : "Ver série mensal"}
        </span>
      </button>

      {open && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
            {([["received", "Recebidos"], ["paid", "Pagos"]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={side === id}
                onClick={() => setSide(id)}
                className="secondary-button"
                style={{
                  padding: "4px 12px", fontSize: 12, minHeight: 32,
                  fontWeight: side === id ? 700 : 500,
                  borderColor: side === id ? "var(--rsbuild-terracotta)" : "var(--line)",
                  background: side === id ? "var(--rsbuild-terracotta-soft)" : "var(--surface)",
                  color: side === id ? "var(--rsbuild-terracotta)" : "var(--ink)"
                }}
              >
                {label}
              </button>
            ))}
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              {side === "received" ? "cliente pagou atrasado — receita" : "pagamos fornecedor atrasado — custo"}
            </span>
          </div>

          {visible.length > 0 ? (
            <div style={{ display: "grid", gap: 6 }}>
              {visible.map((month) => (
                <button
                  key={month.month}
                  type="button"
                  onClick={() => onSelectMonth(interestMonthIntent(month.month))}
                  title={`Filtrar a mesa em Com juros · ${monthlyInterestLabel(month.month)}`}
                  style={{
                    display: "grid", gridTemplateColumns: "72px 1fr auto", alignItems: "center", gap: 10,
                    padding: "6px 8px", borderRadius: 6, border: "1px solid transparent",
                    background: "transparent", color: "var(--ink)", textAlign: "left", cursor: "pointer", minHeight: 44
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>{monthlyInterestLabel(month.month)}</span>
                  <span style={{ display: "grid", gap: 3 }}>
                    <span style={{ height: 8, borderRadius: 4, background: "var(--line)", overflow: "hidden" }}>
                      <span style={{
                        display: "block", height: "100%",
                        width: `${maxInterest > 0 ? Math.max(2, (month.interest / maxInterest) * 100) : 0}%`,
                        background: "var(--rsbuild-terracotta)"
                      }} />
                    </span>
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>
                      {month.titleCount} título(s) · principal {formatCurrency(month.principal)}
                      {month.interestPct !== null ? ` · ${month.interestPct.toLocaleString("pt-BR")}% de juros` : ""}
                      {month.fine > 0 ? ` · multa ${formatCurrency(month.fine)}` : ""}
                      {month.discount > 0 ? ` · desconto ${formatCurrency(month.discount)}` : ""}
                      {month.avgLateDays !== null ? ` · atraso médio ${month.avgLateDays.toLocaleString("pt-BR")} dia(s)` : ""}
                    </span>
                  </span>
                  <strong style={{ fontSize: 13.5 }}>{formatCurrency(month.interest)}</strong>
                </button>
              ))}
              {months.length > 6 && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setExpanded(!expanded)}
                  style={{ justifySelf: "start", padding: "4px 12px", fontSize: 12, minHeight: 32 }}
                >
                  {expanded ? "Mostrar 6 meses" : `Mostrar até 12 meses (${months.length})`}
                </button>
              )}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)", lineHeight: 1.55 }}>
              {coverage.interestWithoutDate > 0
                ? `${coverage.interestWithoutDate} título(s) com juros ${side === "received" ? "recebido" : "pago"} conhecido somando ${formatCurrency(coverage.interestWithoutDateTotal)}, mas sem data de baixa gravada — a série mensal nasce quando a sincronização do histórico gravar a data do movimento.`
                : `Nenhum juros ${side === "received" ? "recebido" : "pago"} conhecido ainda — a série nasce da sincronização do histórico com a quebra juros/multa/desconto.`}
            </p>
          )}

          <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--muted)", lineHeight: 1.55 }}>
            Quebra conhecida em {coverage.known} de {coverage.settled} liquidados ({side === "received" ? "a receber" : "a pagar"});
            título sem quebra fica fora da soma, nunca vira zero. Clicar num mês filtra a mesa em Com juros + período —
            a mesa filtra pela data do movimento bancário e inclui presumido, então a lista pode diferir levemente deste total (mês de liquidação, só real).
          </p>
        </div>
      )}
    </section>
  );
}
