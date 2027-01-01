"use client";

import { useEffect, useState } from "react";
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
  excludedAlreadyExported?: number;
};
type Preview = {
  sides: { payable: SidePreview; receivable: SidePreview };
  duplicatesRemoved: number;
  importWarning?: string;
};

/**
 * Planilhas oficiais Omie preenchidas a partir das baixas registradas.
 * Prévia valida obrigatórios antes de baixar; conferência de título já
 * liquidado não vira linha. Gerar não importa nada no Omie.
 */
type ExportTemplate = {
  id: string; side: "payable" | "receivable"; name: string; version: number;
  is_active: boolean;
  columns: Array<{ letter: string; header: string; required: boolean; field: string | null }>;
};

export function ReturnSpreadsheetPanel({ organizationId }: { organizationId?: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [templates, setTemplates] = useState<ExportTemplate[]>([]);
  const [templatesNote, setTemplatesNote] = useState<string | null>(null);
  // Modelo escolhido por lado: o de Pagar nunca vaza para a planilha de
  // Receber (e vice-versa); vazio = modelo ativo do workspace daquele lado.
  const [selectedTemplates, setSelectedTemplates] = useState<Record<"payable" | "receivable", string>>({ payable: "", receivable: "" });
  const [generatedNote, setGeneratedNote] = useState<string | null>(null);
  const [uploadSide, setUploadSide] = useState<"payable" | "receivable">("receivable");
  const [detectedNote, setDetectedNote] = useState<string | null>(null);

  async function loadTemplates() {
    if (!organizationId) return;
    try {
      const response = await fetch(
        `/api/export-templates?organizationId=${organizationId}`);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setTemplatesNote(payload.detail || "Modelos da empresa indisponíveis.");
        return;
      }
      setTemplates(payload.templates ?? []);
      setTemplatesNote(null);
    } catch { setTemplatesNote("Modelos da empresa indisponíveis."); }
  }
  useEffect(() => { void loadTemplates(); }, [organizationId]);

  async function uploadTemplate(file: File) {
    if (!organizationId) return;
    setBusy("upload"); setError(null); setDetectedNote(null);
    try {
      const form = new FormData();
      form.set("organizationId", organizationId);
      form.set("side", uploadSide);
      form.set("file", file);
      const response = await fetch("/api/export-templates", { method: "POST", body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.detail || "Não foi possível registrar o modelo.");
      const cols = payload.detected?.columns ?? [];
      setDetectedNote(
        `Modelo ${payload.template.name} v${payload.template.version} ativo · ` +
        `${cols.length} coluna(s) detectada(s), ` +
        `${cols.filter((c: { field: string | null }) => c.field).length} mapeada(s): ` +
        cols.map((c: { header: string; field: string | null }) =>
          `${c.header} → ${c.field ?? "não preencher"}`).join(" · "));
      setSelectedTemplates(current => ({ ...current, [uploadSide]: payload.template.id }));
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao registrar o modelo.");
    } finally { setBusy(null); }
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveDownload(response: Response, side?: "payable" | "receivable") {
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
    setGeneratedNote(
      `Arquivo ${side === "payable" ? "Contas a Pagar" : "Contas a Receber"} gerado (${filename}). ` +
      "As baixas incluídas foram marcadas como exportadas e saem da próxima prévia — importar o mesmo arquivo de novo no Omie duplicaria a baixa.");
    // Prévia atualizada na hora: linha exportada não fica clicável de novo.
    const refresh = await fetch("/api/omie/return-spreadsheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId, mode: "preview" }),
    });
    const payload = await refresh.json().catch(() => ({}));
    if (refresh.ok && payload.preview) setPreview(payload.preview as Preview);
  }

  // Prévia ao abrir: pagar e receber separados, contagens visíveis sem clique.
  useEffect(() => {
    if (organizationId) void call("preview");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  async function call(mode: "preview" | "download", side?: "payable" | "receivable") {
    if (!organizationId) return;
    setBusy(mode === "preview" ? "preview" : side ?? "download");
    setError(null);
    if (mode === "download") setGeneratedNote(null);
    try {
      const response = await fetch("/api/omie/return-spreadsheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId, mode, side,
          templateId: side ? selectedTemplates[side] || undefined : undefined,
        }),
      });
      if (mode === "preview") {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.detail || "Não foi possível gerar a prévia.");
        setPreview(payload.preview as Preview);
        return;
      }
      if (!response.ok) {
        let payload = await response.json().catch(() => ({}));
        if (payload.preview) setPreview(payload.preview as Preview);
        // Regeração escopada: a confirmação vale só para o lote do 409
        // (decisionKeys + fingerprint). Se o lote mudar entre confirmar
        // e gerar, o servidor devolve 409 com o escopo novo e o operador
        // confirma de novo sobre o lote atual — no máximo 3 rodadas.
        for (let attempt = 0; attempt < 3; attempt++) {
          if (payload.error !== "export_already_generated"
              || !payload.regenerateScope
              || !window.confirm(`${payload.detail}\n\nGerar outra vez mesmo assim?`)) {
            break;
          }
          const retry = await fetch("/api/omie/return-spreadsheet", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ organizationId, mode, side,
              templateId: side ? selectedTemplates[side] || undefined : undefined,
              confirmRegenerate: true,
              regenerateDecisionKeys: payload.regenerateScope.decisionKeys,
              regenerateFingerprint: payload.regenerateScope.fingerprint }),
          });
          if (retry.ok) {
            await saveDownload(retry, side);
            return;
          }
          payload = await retry.json().catch(() => ({}));
          if (payload.preview) setPreview(payload.preview as Preview);
        }
        throw new Error(payload.detail || "Nenhuma linha válida para gerar.");
      }
      await saveDownload(response, side);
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
      <div style={{ display: "grid", gap: 6, border: "1px solid var(--border)", borderRadius: 10, padding: 12, alignContent: "start" }}>
        <strong style={{ fontSize: 13.5 }}>
          {label} — planilha separada: {data.rows} linha(s) · títulos {formatCurrency(data.totalAmountMinor / 100)}
          {" · "}baixado no banco {formatCurrency(data.totalSettlementMinor / 100)}
        </strong>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
          {data.excludedConferences} conferência(s) de título já liquidado fora da planilha
          {data.excludedAlreadyExported
            ? ` · ${data.excludedAlreadyExported} baixa(s) já exportada(s) fora desta geração`
            : ""}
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
          title={!data.rows ? "Sem baixa nova elegível para exportar neste lado" : undefined}
          aria-describedby={!data.rows ? `sem-linhas-${side}` : undefined}
          onClick={() => void call("download", side)}
        >
          {busy === side ? "Gerando…" : `Baixar ${label} (.xlsx)`}
        </button>
        {!data.rows && (
          <span id={`sem-linhas-${side}`} role="status" style={{ fontSize: 12.5, color: "var(--muted)" }}>
            Sem baixa nova elegível para exportar neste lado — conferências e baixas já exportadas não geram arquivo novo.
          </span>
        )}
      </div>
    );
  };

  return (
    <section className="panel" style={{ marginTop: 24 }} aria-label="Fechamento: exportar formato Omie" id="exportar-formato-omie">
      <div className="panel-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2>Fechamento · Exportar formato Omie</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
            Duas planilhas separadas — Contas a Pagar e Contas a Receber — preenchidas só das baixas executadas em título aberto no Omie, cada uma no modelo ativo do seu lado. Conferência de título já liquidado não vira linha e baixa já exportada não reentra. Gerar o arquivo não importa nada no Omie — a importação é conferida por você no ERP.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          style={{ minHeight: 44 }}
          disabled={!organizationId || busy !== null}
          onClick={() => void call("preview")}
        >
          {busy === "preview" ? "Conferindo…" : "Conferir baixas: separar Pagar e Receber"}
        </button>
      </div>
      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {(["receivable", "payable"] as const).map((side) => (
            <label key={side} style={{ fontSize: 13, display: "grid", gap: 4 }}>
              {side === "payable" ? "Modelo Contas a Pagar" : "Modelo Contas a Receber"}
              <select
                value={selectedTemplates[side]}
                onChange={(event) => setSelectedTemplates(current => ({ ...current, [side]: event.target.value }))}
                style={{ minHeight: 44, maxWidth: "100%" }}
                aria-label={side === "payable" ? "Modelo Contas a Pagar" : "Modelo Contas a Receber"}
              >
                <option value="">Modelo ativo do workspace (automático)</option>
                {templates.filter((t) => t.is_active && t.side === side).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} v{t.version}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select
            value={uploadSide}
            onChange={(event) => setUploadSide(event.target.value as "payable" | "receivable")}
            style={{ minHeight: 44 }}
            aria-label="Lado do modelo da empresa"
          >
            <option value="receivable">Modelo Contas a Receber</option>
            <option value="payable">Modelo Contas a Pagar</option>
          </select>
          <label className="secondary-button" style={{ minHeight: 44, display: "inline-flex", alignItems: "center", cursor: "pointer" }}>
            {busy === "upload" ? "Registrando modelo…" : "Adicionar modelo da empresa (.xlsx)"}
            <input
              type="file" accept=".xlsx" hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadTemplate(file);
                event.target.value = "";
              }}
            />
          </label>
        </div>
        <span role="status" style={{ fontSize: 12.5, color: "var(--muted)" }}>
          Modelos salvos neste workspace:{" "}
          {(["payable", "receivable"] as const).map((side) => {
            const active = templates.filter((t) => t.side === side && t.is_active).sort((a, b) => b.version - a.version)[0];
            return `${side === "payable" ? "Pagar" : "Receber"}: ${active ? `${active.name} v${active.version} (ativo)` : "Omie oficial"}`;
          }).join(" · ")}
          {" "}— a exportação usa o modelo ativo de cada lado.
        </span>
        {templatesNote && (
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{templatesNote}</span>
        )}
        {detectedNote && <span role="status" style={{ fontSize: 12.5 }}>{detectedNote}</span>}
      </div>
      {preview?.importWarning && (
        <p role="alert" style={{ fontSize: 12.5, marginTop: 12 }}>
          ⚠️ {preview.importWarning}
        </p>
      )}
      {generatedNote && <p role="status" style={{ fontSize: 12.5 }}>{generatedNote}</p>}
      {error && <p role="alert" style={{ fontSize: 13 }}>{error}</p>}
      {preview && (
        <div style={{ display: "grid", gap: 16, marginTop: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))" }}>
          {sideBlock("receivable", "Contas a Receber")}
          {sideBlock("payable", "Contas a Pagar")}
        </div>
      )}
    </section>
  );
}
