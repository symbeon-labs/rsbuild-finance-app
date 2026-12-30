"use client";

/**
 * Liquidez compacta logo depois das contas e antes da Ação imediata
 * (revisão Torre, JX 30/12/2026). A Torre ainda não recebe saldo atual
 * por conta: o movimento líquido do período fica nas contas acima e não
 * é caixa livre. Sem valor inventado e sem zeros grandes — livre, reserva
 * e vinculado só ganham número quando houver saldo atual classificado.
 */
export function TorreLiquidezCompacta() {
  return (
    <section
      aria-label="Liquidez do caixa"
      className="panel"
      style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "12px 16px" }}
    >
      <strong style={{ fontSize: 13.5 }}>Liquidez do caixa</strong>
      <span style={{ fontSize: 13, color: "var(--muted)", flex: "1 1 280px", lineHeight: 1.45 }}>
        Saldo atual por conta ainda não é fonte da Torre — o movimento líquido do período está nas contas acima e não é caixa livre.
      </span>
      <span className="subtle-tag">Livre · sem saldo atual</span>
      <span className="subtle-tag">Reserva · sem saldo atual</span>
      <span className="subtle-tag">Vinculado · sem saldo atual</span>
    </section>
  );
}
