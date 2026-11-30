"use client";

export interface ChartPoint {
  label: string;
  incoming: number;
  outgoing: number;
}

function money(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function shortLabel(label: string): string {
  if (/^\d{4}-\d{2}$/.test(label)) {
    const [year, month] = label.split("-");
    return `${month}/${year.slice(2)}`;
  }
  return label.length > 12 ? `${label.slice(0, 11)}…` : label;
}

/** Colunas de entradas e saídas com linha de saldo. Catálogo único de gráficos do RSBUILD OS. */
export function CashFlowChart({ points, label }: { points: ChartPoint[]; label: string }) {
  const width = 640;
  const height = 240;
  const pad = { top: 16, right: 12, bottom: 32, left: 8 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...points.flatMap((point) => [point.incoming, point.outgoing]));
  const group = points.length ? innerW / points.length : innerW;
  let running = 0;
  const balances = points.map((point) => {
    running += point.incoming - point.outgoing;
    return running;
  });
  const balanceMax = Math.max(1, ...balances.map((value) => Math.abs(value)), max);
  const y = (value: number) => pad.top + innerH - (value / balanceMax) * innerH;
  const line = balances.map((value, index) => {
    const x = pad.left + group * index + group / 2;
    return `${index === 0 ? "M" : "L"}${x},${y(Math.max(value, 0))}`;
  }).join(" ");

  if (!points.length) {
    return <p className="rs-chart-empty">Sem série para o período selecionado.</p>;
  }

  return (
    <figure className="rs-chart">
      <div className="rs-chart-legend">
        <span><i className="rs-swatch rs-swatch--in" /> Entradas</span>
        <span><i className="rs-swatch rs-swatch--out" /> Saídas</span>
        <span><i className="rs-swatch rs-swatch--line" /> Saldo acumulado</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="rs-chart-svg">
        <title>{label}</title>
        {[0, 0.5, 1].map((tick) => {
          const yy = pad.top + innerH - tick * innerH;
          return <line key={tick} x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} className="rs-chart-grid" />;
        })}
        {points.map((point, index) => {
          const x = pad.left + group * index + group * 0.18;
          const barW = Math.max(4, group * 0.28);
          const inH = (point.incoming / balanceMax) * innerH;
          const outH = (point.outgoing / balanceMax) * innerH;
          return (
            <g key={point.label}>
              <rect className="rs-bar-in" x={x} y={pad.top + innerH - inH} width={barW} height={inH} rx="2">
                <title>{`${shortLabel(point.label)} entradas ${money(point.incoming)}`}</title>
              </rect>
              <rect className="rs-bar-out" x={x + barW + 3} y={pad.top + innerH - outH} width={barW} height={outH} rx="2">
                <title>{`${shortLabel(point.label)} saídas ${money(point.outgoing)}`}</title>
              </rect>
              <text x={pad.left + group * index + group / 2} y={height - 8} textAnchor="middle" className="rs-chart-label">{shortLabel(point.label)}</text>
            </g>
          );
        })}
        <path d={line} className="rs-chart-line" />
      </svg>
      <table className="rs-chart-table">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Período</th>
            <th scope="col">Entradas</th>
            <th scope="col">Saídas</th>
            <th scope="col">Resultado</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.label}>
              <th scope="row">{shortLabel(point.label)}</th>
              <td>{money(point.incoming)}</td>
              <td>{money(point.outgoing)}</td>
              <td>{money(point.incoming - point.outgoing)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export interface HorizontalBar {
  label: string;
  value: number;
}

export function HorizontalBars({ items, label }: { items: HorizontalBar[]; label: string }) {
  const max = Math.max(1, ...items.map((item) => Math.abs(item.value)));
  if (!items.length) return <p className="rs-chart-empty">Sem dados para compor o gráfico.</p>;
  return (
    <figure className="rs-chart">
      <div className="rs-hbars" role="img" aria-label={label}>
        {items.slice(0, 8).map((item) => (
          <div key={item.label} className="rs-hbar">
            <span>{item.label}</span>
            <div className="rs-hbar-track">
              <div className="rs-hbar-fill" style={{ width: `${Math.max(2, (Math.abs(item.value) / max) * 100)}%` }} />
            </div>
            <strong>{money(item.value)}</strong>
          </div>
        ))}
      </div>
      <table className="rs-chart-table">
        <caption>{label}</caption>
        <thead><tr><th scope="col">Categoria</th><th scope="col">Valor</th></tr></thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.label}><th scope="row">{item.label}</th><td>{money(item.value)}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
