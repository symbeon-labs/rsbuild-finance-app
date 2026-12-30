"use client";

import { formatCurrency } from "@/lib/finance";
import type { TorreContext } from "./use-torre-controle";

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const [year, month, day] = iso.split("-");
  return year && month && day ? `${day}/${month}/${year}` : iso;
}

/**
 * Primeiro dado da Torre (JX, 29/12/2026): movimentação por conta logo após
 * cabeçalho/trilha, antes de KPIs, Juros por mês e abas. Cada conta
 * identificada (banco + agência/conta quando a fonte traz), entradas,
 * saídas e saldo do período dos extratos carregados; o total fecha com a
 * soma das contas. Clique abre Lançamentos filtrado pela conta.
 */
export function TorreMovimentacoesPorConta({ ctx }: { ctx: TorreContext }) {
  const { bankDistribution, onNavigateToTab } = ctx;
  const { items, count, incoming, outgoing, balance, total, periodStart, periodEnd } =
    bankDistribution;
  const maxTotal = Math.max(0, ...items.map((item) => item.total));
  const bar = (incomingValue: number, outgoingValue: number, label: string) => {
    const rowTotal = incomingValue + outgoingValue;
    const width = maxTotal > 0 ? Math.max(2, (rowTotal / maxTotal) * 100) : 0;
    const incomingShare = rowTotal > 0 ? (incomingValue / rowTotal) * 100 : 0;
    return (
      <div
        role="img"
        aria-label={`Barrinha de ${label}: entradas ${formatCurrency(incomingValue)}, saídas ${formatCurrency(outgoingValue)}; comprimento proporcional ao volume da maior conta`}
        style={{ display: "flex", width: `${width}%`, minWidth: 48, height: 8, borderRadius: 4, overflow: "hidden", background: "var(--surface-raised)", marginTop: 6 }}
      >
        <span style={{ width: `${incomingShare}%`, background: "var(--green)" }} />
        <span style={{ flex: 1, background: "var(--rsbuild-terracotta)" }} />
      </div>
    );
  };
  const period = periodStart && periodEnd
    ? periodStart === periodEnd
      ? formatDate(periodStart)
      : `${formatDate(periodStart)} a ${formatDate(periodEnd)}`
    : null;

  return (
    <section className="panel" aria-label="Movimentações por conta">
      <div className="panel-heading">
        <div>
          <h2>Movimentações por conta</h2>
          <p>
            {count > 0
              ? `${count.toLocaleString("pt-BR")} lançamento(s)${period ? ` · ${period}` : ""} · entradas (verde), saídas (terracota) e saldo por conta · barrinha proporcional ao volume da maior conta`
              : "Nenhuma movimentação bancária importada ainda."}
          </p>
        </div>
        <span className="subtle-tag">MULTIBANCO</span>
      </div>

      {items.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Conta</th>
                <th scope="col" className="dre-num">Lançamentos</th>
                <th scope="col" className="dre-num">Entradas</th>
                <th scope="col" className="dre-num">Saídas</th>
                <th scope="col" className="dre-num">Saldo do período</th>
                <th scope="col" className="dre-num">Participação</th>
                <th scope="col"><span className="sr-only">Abrir</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.accountId ?? "unidentified"}>
                  <td>
                    <strong>{item.label}</strong>
                    {bar(item.incoming, item.outgoing, item.label)}
                  </td>
                  <td className="dre-num">{item.count.toLocaleString("pt-BR")}</td>
                  <td className="dre-num">{formatCurrency(item.incoming)}</td>
                  <td className="dre-num">{formatCurrency(item.outgoing)}</td>
                  <td className={`dre-num ${item.balance >= 0 ? "positive" : "negative"}`}>
                    {formatCurrency(item.balance)}
                  </td>
                  <td className="dre-num">
                    {total > 0 ? `${item.sharePercent}%` : "—"}
                  </td>
                  <td className="dre-num">
                    {item.accountId ? (
                      <button
                        type="button"
                        className="text-button"
                        style={{ minHeight: 44 }}
                        onClick={() => onNavigateToTab("movimentacoes", item.accountId ?? undefined)}
                        aria-label={`Ver lançamentos de ${item.label}`}
                      >
                        Ver lançamentos →
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td><strong>Total</strong>{bar(incoming, outgoing, "Total")}</td>
                <td className="dre-num"><strong>{count.toLocaleString("pt-BR")}</strong></td>
                <td className="dre-num"><strong>{formatCurrency(incoming)}</strong></td>
                <td className="dre-num"><strong>{formatCurrency(outgoing)}</strong></td>
                <td className={`dre-num ${balance >= 0 ? "positive" : "negative"}`}>
                  <strong>{formatCurrency(balance)}</strong>
                </td>
                <td className="dre-num"><strong>100%</strong></td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p style={{ color: "var(--muted)", fontSize: 13 }}>
          Importe um extrato em Entradas para ver a movimentação de cada conta aqui.
        </p>
      )}
    </section>
  );
}
