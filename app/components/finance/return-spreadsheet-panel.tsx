"use client";

import { useState } from "react";
import { formatCurrency } from "@/lib/finance";

type SidePreview = {
  rows: number;
  totalAmountMinor: number;
  totalSettlementMinor: number;
  exceptions: Array<{
    decisionKey: string;
    documentNumber: string | null;
    counterpartyName: string | null;
    missing: string[];
    reason?: string;
  }>;
  warnings?: Array<{
    decisionKey: string;
    documentNumber: string | null;
    counterpartyName: string | null;
    unexplainedMinor: number;
    reason: string;
  }>;
  excludedConferences: number;
};
type Preview = {
  sides: { payable: SidePreview; receivable: SidePreview };
  duplicatesRemoved: number;
};

/**
 * Planilhas oficiais Omie preenchidas a partir das baixas registradas.
 * Prévia valida obrigatórios antes de baixar; conferência de título já
 * liquidado não vira linha. Gerar não importa nada no Omie.
 */
export function ReturnSpreadsheetPanel({ organizationId }: { organizationId?: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call(mode: "preview" | "download", side?: "payable" | "receivable") {
    if (!organizationId) return;
    setBusy(mode === "preview" ? "preview" : side ?? "download");
    setError(null);
    try {
      const response = await fetch("/api/omie/return-spreadsheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, mode, side }),
      });
      if (mode === "preview") {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.detail || "Não foi possível gerar a prévia.");
        setPreview(payload.preview as Preview);
        return;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (payload.preview) setPreview(payload.preview as Preview);
        throw new Error(payload.detail || "Nenhuma linha válida para gerar.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1]
        ?? `omie_planilha_${side}.xlsx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao gerar a planilha.");
    } finally {
      setBusy(null);
    }
  }

  const sideBlock = (side: "payable" | "receivable", label: string) => {
    const data = preview?.sides[side];
    if (!data) return null;
    return (
      <div style={{ display: "grid", gap: 6 }}>
        <strong style={{ fontSize: 13.5 }}>
          {label}: {data.rows} linha(s) · títulos {formatCurrency(data.totalAmountMinor / 100)}
          {" · "}baixado no banco {formatCurrency(data.totalSettlementMinor / 100)}
        </strong>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
          {data.excludedConferences} conferência(s) de título já liquidado fora da planilha
          {data.exceptions.length
            ? ` · ${data.exceptions.length} exceção(ões) sem obrigatório`
            : " · obrigatórios completos"}
        </span>
        {data.exceptions.slice(0, 5).map((exception) => (
          <span key={exception.decisionKey} role="alert" style={{ fontSize: 12.5 }}>
            ⚠️ {exception.documentNumber ?? "sem documento"}
            {exception.counterpartyName ? ` · ${exception.counterpartyName}` : ""}
            {" — "}{exception.reason ?? `falta ${exception.missing.join(", ")}`}
          </span>
        ))}
        {(data.warnings ?? []).slice(0, 5).map((warning) => (
          <span key={warning.decisionKey} role="alert" style={{ fontSize: 12.5 }}>
            ⚠️ {warning.documentNumber ?? "sem documento"}
            {warning.counterpartyName ? ` · ${warning.counterpartyName}` : ""}
            {" — divergência de "}{formatCurrency(Math.abs(warning.unexplainedMinor) / 100)}
            {" sem explicação. "}{warning.reason}
          </span>
        ))}
        <button
          type="button"
          className="secondary-button"
          style={{ minHeight: 44, justifySelf: "start" }}
          disabled={!data.rows || busy !== null}
          onClick={() => void call("download", side)}
        >
          {busy === side ? "Gerando…" : `Baixar ${label} (.xlsx)`}
        </button>
      </div>
    );
  };

  return (
    <section className="panel" style={{ marginTop: 24 }} aria-label="Planilhas oficiais Omie">
      <div className="panel-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2>Planilhas oficiais Omie</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
            Preenchidas das baixas registradas, sem digitação. Gerar o arquivo não importa nada no Omie.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          style={{ minHeight: 44 }}
          disabled={!organizationId || busy !== null}
          onClick={() => void call("preview")}
        >
          {busy === "preview" ? "Conferindo…" : "Conferir prévia"}
        </button>
      </div>
      {error && <p role="alert" style={{ fontSize: 13 }}>{error}</p>}
      {preview && (
        <div style={{ display: "grid", gap: 16, marginTop: 12 }}>
          {sideBlock("receivable", "Contas a Receber")}
          {sideBlock("payable", "Contas a Pagar")}
        </div>
      )}
    </section>
  );
}
