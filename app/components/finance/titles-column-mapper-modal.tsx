"use client";

import { useMemo, useRef, useState } from "react";
import { useDialogBehavior } from "@/app/components/ui/dialog";
import {
  SpreadsheetSheetPreview,
  TitleColumnMapping,
  ReceivableTitle,
  suggestTitleColumnMapping,
  parseTitlesWithMapping
} from "@/lib/reconciliation";

type ReconciliationRow = { inputIndex: number; status: "exact" | "divergent" | "probable" | "ambiguous" | "new" | "duplicate_in_file"; matchedTitleIds: string[]; reason: string; differences: string[] };
type ReconciliationPayload = { results: ReconciliationRow[]; summary: Record<ReconciliationRow["status"], number> };

interface TitlesColumnMapperModalProps {
  organizationId: string;
  fileName: string;
  sheets: SpreadsheetSheetPreview[];
  initialDirectionMode?: "auto" | "receivable" | "payable";
  onConfirm: (titles: ReceivableTitle[]) => Promise<void> | void;
  onClose: () => void;
}

export function TitlesColumnMapperModal({
  organizationId,
  fileName,
  sheets,
  initialDirectionMode,
  onConfirm,
  onClose
}: TitlesColumnMapperModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(true, onClose, dialogRef);
  const [sheetIndex, setSheetIndex] = useState(0);
  const currentSheet = sheets[sheetIndex] || { name: fileName, rows: [] };
  const initialSuggestion = useMemo(
    () => suggestTitleColumnMapping(currentSheet),
    [currentSheet]
  );

  const [headerRowIndex, setHeaderRowIndex] = useState<number>(initialSuggestion.headerRowIndex);
  const [valueCol, setValueCol] = useState<number>(initialSuggestion.valueCol);
  const [dueDateCol, setDueDateCol] = useState<number>(initialSuggestion.dueDateCol);
  const [customerCol, setCustomerCol] = useState<number>(initialSuggestion.customerCol ?? -1);
  const [documentCol, setDocumentCol] = useState<number>(initialSuggestion.documentCol ?? -1);
  const [bankAccountCol, setBankAccountCol] = useState<number>(initialSuggestion.bankAccountCol ?? -1);
  const [typeCol, setTypeCol] = useState<number>(initialSuggestion.typeCol ?? -1);
  const [directionMode, setDirectionMode] = useState<"auto" | "receivable" | "payable">(
    initialDirectionMode ?? initialSuggestion.directionMode
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reconciliation, setReconciliation] = useState<ReconciliationPayload | null>(null);
  const [selectedNew, setSelectedNew] = useState<number[]>([]);
  const [reconciliationError, setReconciliationError] = useState("");

  const handleSheetChange = (nextIdx: number) => {
    setSheetIndex(nextIdx);
    const nextSheet = sheets[nextIdx];
    if (nextSheet) {
      const sug = suggestTitleColumnMapping(nextSheet);
      setHeaderRowIndex(sug.headerRowIndex);
      setValueCol(sug.valueCol);
      setDueDateCol(sug.dueDateCol);
      setCustomerCol(sug.customerCol ?? -1);
      setDocumentCol(sug.documentCol ?? -1);
      setBankAccountCol(sug.bankAccountCol ?? -1);
      setTypeCol(sug.typeCol ?? -1);
      setDirectionMode(initialDirectionMode ?? sug.directionMode);
    }
  };

  const maxCols = useMemo(
    () => Math.max(...currentSheet.rows.slice(0, 20).map((r) => r.length), 1),
    [currentSheet.rows]
  );

  const columnOptions = useMemo(() => {
    const headerCells = headerRowIndex >= 0 ? currentSheet.rows[headerRowIndex] || [] : [];
    return Array.from({ length: maxCols }, (_, idx) => {
      const label = headerCells[idx] ? `${headerCells[idx]} (Col ${idx + 1})` : `Coluna ${idx + 1}`;
      return { idx, label };
    });
  }, [currentSheet.rows, headerRowIndex, maxCols]);

  const mapping: TitleColumnMapping = useMemo(
    () => ({
      sheetIndex,
      headerRowIndex,
      valueCol,
      dueDateCol,
      customerCol: customerCol >= 0 ? customerCol : undefined,
      documentCol: documentCol >= 0 ? documentCol : undefined,
      bankAccountCol: bankAccountCol >= 0 ? bankAccountCol : undefined,
      typeCol: typeCol >= 0 ? typeCol : undefined,
      directionMode
    }),
    [sheetIndex, headerRowIndex, valueCol, dueDateCol, customerCol, documentCol, bankAccountCol, typeCol, directionMode]
  );

  const previewResult = useMemo(
    () => parseTitlesWithMapping(sheets, mapping),
    [sheets, mapping]
  );

  const previewRows = useMemo(() => {
    const start = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
    return currentSheet.rows.slice(start, start + 5);
  }, [currentSheet.rows, headerRowIndex]);

  async function handleConfirm() {
    if (!previewResult.titles.length || isSubmitting) return;
    setIsSubmitting(true);
    setReconciliationError("");
    try {
      const response = await fetch(`/api/titles/reconcile?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ titles: previewResult.titles.map((title) => ({
          direction: title.category === "payable" ? "payable" : "receivable",
          documentNumber: title.documentNumber,
          counterparty: title.customerName,
          counterpartyDocument: title.customerDoc ?? null,
          dueDate: title.dueDate,
          amountMinor: Math.round(Math.abs(title.amount) * 100)
        })) })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível reconciliar os títulos.");
      const result = payload as ReconciliationPayload;
      setReconciliation(result);
      setSelectedNew(result.results.filter((row) => row.status === "new").map((row) => row.inputIndex));
    } catch (error) {
      setReconciliationError(error instanceof Error ? error.message : "Falha na reconciliação.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleApproveImport() {
    if (!reconciliation || isSubmitting) return;
    const approved = selectedNew.map((index) => previewResult.titles[index]).filter(Boolean);
    if (!approved.length) return;
    setIsSubmitting(true);
    try {
      await onConfirm(approved);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(15, 23, 42, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px"
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Mapear colunas de ${fileName}`}
        tabIndex={-1}
        className="panel"
        style={{
          width: "min(880px, 100%)",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg)",
          color: "var(--ink)",
          border: "1px solid var(--line)",
          borderRadius: "12px",
          padding: "24px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)"
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", marginBottom: "16px" }}>
          <div>
            <div className="eyebrow">IMPORTADOR UNIVERSAL DE PLANILHAS</div>
            <h2 style={{ margin: "4px 0" }}>Mapear Colunas: {fileName}</h2>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--muted)" }}>
              Planilha fora do padrão automático. Indique abaixo quais colunas correspondem a cada campo para importar de qualquer ERP ou Excel.
            </p>
          </div>
          <button type="button" className="secondary-button" onClick={onClose} disabled={isSubmitting}>
            ✕ Fechar
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px", marginBottom: "16px" }}>
          {sheets.length > 1 && (
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
              Aba da Planilha
              <select disabled={!!reconciliation}
                value={sheetIndex}
                onChange={(e) => handleSheetChange(Number(e.target.value))}
                style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
              >
                {sheets.map((s, idx) => (
                  <option key={s.name + idx} value={idx}>{s.name}</option>
                ))}
              </select>
            </label>
          )}

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Linha do Cabeçalho
            <select disabled={!!reconciliation}
              value={headerRowIndex}
              onChange={(e) => setHeaderRowIndex(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              <option value={-1}>Sem cabeçalho (dados na Linha 1)</option>
              {currentSheet.rows.slice(0, 15).map((r, idx) => (
                <option key={idx} value={idx}>
                  Linha {idx + 1}: {r.filter(Boolean).slice(0, 3).join(" | ").slice(0, 32)}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Natureza dos Títulos
            <select disabled={!!reconciliation}
              value={directionMode}
              onChange={(e) => setDirectionMode(e.target.value as "auto" | "receivable" | "payable")}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              <option value="auto">Automático (sinal +/- ou coluna Tipo)</option>
              <option value="receivable">📥 Tudo Contas a Receber</option>
              <option value="payable">📤 Tudo Contas a Pagar</option>
            </select>
          </label>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px", marginBottom: "18px" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Coluna de Valor *
            <select disabled={!!reconciliation}
              value={valueCol}
              onChange={(e) => setValueCol(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Coluna de Vencimento / Data *
            <select disabled={!!reconciliation}
              value={dueDateCol}
              onChange={(e) => setDueDateCol(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Cliente / Fornecedor / Descrição
            <select disabled={!!reconciliation}
              value={customerCol}
              onChange={(e) => setCustomerCol(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              <option value={-1}>(Opcional / Não mapear)</option>
              {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Nº Documento / NF
            <select disabled={!!reconciliation}
              value={documentCol}
              onChange={(e) => setDocumentCol(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              <option value={-1}>(Gerar automático)</option>
              {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Conta Bancária / Banco
            <select disabled={!!reconciliation}
              value={bankAccountCol}
              onChange={(e) => setBankAccountCol(Number(e.target.value))}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            >
              <option value={-1}>(Opcional / Não mapear)</option>
              {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
            </select>
          </label>

          {directionMode === "auto" && (
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
              Coluna Tipo (Pagar/Receber)
              <select disabled={!!reconciliation}
                value={typeCol}
                onChange={(e) => setTypeCol(Number(e.target.value))}
                style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
              >
                <option value={-1}>(Detectar pelo sinal +/-)</option>
                {columnOptions.map((o) => <option key={o.idx} value={o.idx}>{o.label}</option>)}
              </select>
            </label>
          )}
        </div>

        <div style={{ marginBottom: "16px" }}>
          <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "6px" }}>
            Prévia das primeiras linhas ({previewResult.titles.length} título(s) válido(s) reconhecido(s))
          </div>
          <div role="status" aria-live="polite" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, fontSize: 12 }}>
            <span><strong>{previewResult.diagnostics.validRows}</strong> válidos</span>
            <span>·</span>
            <span><strong>{previewResult.diagnostics.rejectedRows}</strong> rejeitados</span>
            <span>·</span>
            <span><strong>{previewResult.diagnostics.aggregateRows}</strong> totalizadores ignorados</span>
            {previewResult.diagnostics.invalidValueRows > 0 && <span>· {previewResult.diagnostics.invalidValueRows} com valor inválido</span>}
            {previewResult.diagnostics.invalidDateRows > 0 && <span>· {previewResult.diagnostics.invalidDateRows} com data inválida</span>}
          </div>
          {previewResult.errors.length > 0 && (
            <div style={{ padding: "8px 10px", marginBottom: 8, borderRadius: 6, background: "rgba(220, 38, 38, .08)", color: "var(--red, #DC2626)", fontSize: 12 }}>
              {previewResult.errors.slice(0, 4).map((error, index) => <div key={index}>{error}</div>)}
            </div>
          )}
          <div className="table-wrap" style={{ maxHeight: "190px", overflow: "auto", border: "1px solid var(--line)", borderRadius: "8px" }}>
            <table>
              <thead>
                <tr>
                  {columnOptions.map((o) => (
                    <th key={o.idx} style={{ fontSize: "12px", whiteSpace: "nowrap" }}>{o.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {columnOptions.map((o) => (
                      <td key={o.idx} style={{ fontSize: "12px", whiteSpace: "nowrap" }}>{row[o.idx] || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {reconciliation && (
          <section aria-live="polite" style={{ margin: "16px 0", padding: "14px", border: "1px solid var(--line)", borderRadius: "8px" }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Resultado da reconciliação</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, marginBottom: 12 }}>
              {Object.entries(reconciliation.summary).map(([status, count]) => (
                <span key={status} style={{ padding: "4px 8px", borderRadius: 6, background: "var(--surface, rgba(127,127,127,.12))" }}>{status.replaceAll("_", " ")}: {count}</span>
              ))}
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)" }}>Somente títulos classificados como novos podem ser importados nesta etapa. Correspondências exatas, divergentes, prováveis, ambíguas e duplicadas ficam bloqueadas para revisão separada.</p>
            <div style={{ maxHeight: 220, overflow: "auto" }}>
              {reconciliation.results.map((row) => {
                const title = previewResult.titles[row.inputIndex];
                const canImport = row.status === "new";
                return <label key={row.inputIndex} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "7px 0", borderTop: "1px solid var(--line)", fontSize: 12, opacity: canImport ? 1 : .7 }}>
                  <input type="checkbox" disabled={!canImport} checked={selectedNew.includes(row.inputIndex)} onChange={(event) => setSelectedNew((current) => event.target.checked ? [...current, row.inputIndex] : current.filter((index) => index !== row.inputIndex))} />
                  <span><strong>{title?.customerName || "Contraparte não identificada"}</strong> · {title?.documentNumber} · {row.status}<br /><span style={{ color: "var(--muted)" }}>{row.reason}{row.differences.length ? ` Diferenças: ${row.differences.join(", ")}.` : ""}</span></span>
                </label>;
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button type="button" className="secondary-button" onClick={() => { setReconciliation(null); setSelectedNew([]); }}>Voltar ao mapeamento</button>
              <button type="button" className="primary-button" disabled={!selectedNew.length || isSubmitting} onClick={handleApproveImport}>{isSubmitting ? "Importando..." : `Importar ${selectedNew.length} novo(s)`}</button>
            </div>
          </section>
        )}
        {reconciliationError && <div role="alert" style={{ color: "var(--red, #DC2626)", fontSize: 12, margin: "10px 0" }}>{reconciliationError}</div>}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <span style={{ fontSize: "13px", color: previewResult.titles.length > 0 ? "var(--green, #16A34A)" : "var(--red, #DC2626)", fontWeight: 600 }}>
            {previewResult.titles.length > 0
              ? `✓ ${previewResult.titles.length} título(s) pronto(s) para importar`
              : "Selecione as colunas de Valor e Vencimento/Data válidas."}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" className="secondary-button" onClick={onClose} disabled={isSubmitting}>
              Cancelar
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={previewResult.titles.length === 0 || isSubmitting || !!reconciliation}
              onClick={handleConfirm}
            >
              {isSubmitting ? "Analisando..." : reconciliation ? "Reconciliação concluída" : "Analisar títulos"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
