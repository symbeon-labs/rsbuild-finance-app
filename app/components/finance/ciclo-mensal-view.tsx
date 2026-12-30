"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHelpBanner } from "@/app/components/shell/page-help-banner";
import { ReturnSpreadsheetPanel } from "./return-spreadsheet-panel";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { FinancialDocumentRole } from "@/lib/data-intake-validation";
import { groupCycleDocuments, type CycleImportedStatement } from "@/lib/cycle-document-folders";

type CycleFile = {
  file: File;
  role: FinancialDocumentRole | null;
  competence: string;
};

type CycleDocument = {
  id: string;
  original_filename: string;
  media_type: string;
  file_size_bytes: number;
  status: "received" | "under_review" | "accepted" | "rejected";
  financial_competence: string | null;
  financial_document_role: FinancialDocumentRole | null;
  uploaded_at: string;
  file_sha256?: string | null;
  bank_folder?: string | null;
  bank_account_id?: string | null;
  bank_mapping_status?: "mapped" | "unmapped" | null;
};

type ProcessHandler = (file: File, role: FinancialDocumentRole) => Promise<void> | void;

const ROLE_LABELS: Record<FinancialDocumentRole, string> = {
  bank_statement: "Extrato bancário",
  receivable_titles: "Títulos a receber",
  payable_titles: "Títulos a pagar",
  supporting_document: "Documento de apoio"
};

const CYCLE_STATUS_LABELS: Record<CycleDocument["status"], string> = {
  received: "Recebido",
  under_review: "Em análise",
  accepted: "Verificado",
  rejected: "Requer revisão"
};

function detectCompetence(fileName: string): string {
  const name = fileName.toLowerCase();
  const numeric = name.match(/(20\d{2})[-_ ]?(0[1-9]|1[0-2])/);
  if (numeric) return `${numeric[1]}-${numeric[2]}`;

  const months: Record<string, string> = {
    jan: "01", janeiro: "01", feb: "02", fev: "02", fevereiro: "02",
    mar: "03", marco: "03", março: "03", apr: "04", abr: "04", abril: "04",
    may: "05", mai: "05", maio: "05", jun: "06", junho: "06",
    jul: "07", julho: "07", aug: "08", ago: "08", agosto: "08",
    sep: "09", set: "09", setembro: "09", oct: "10", out: "10", outubro: "10",
    nov: "11", novembro: "11", dec: "12", dez: "12", dezembro: "12"
  };
  const named = name.match(/(jan(?:eiro)?|feb(?:ruary)?|fev(?:ereiro)?|mar(?:ço|co)?|apr(?:il)?|abr(?:il)?|may|mai(?:o)?|jun(?:e|ho)?|jul(?:y|ho)?|aug(?:ust)?|ago(?:sto)?|sep(?:tember)?|set(?:embro)?|oct(?:ober)?|out(?:ubro)?|nov(?:ember|embro)?|dec(?:ember)?|dez(?:embro)?)[-_ ]?(20\d{2})/i);
  if (named) {
    const key = named[1].toLowerCase();
    const month = months[key] ?? months[key.slice(0, 3)];
    if (month) return `${named[2]}-${month}`;
  }
  return "";
}

function detectRole(fileName: string): FinancialDocumentRole | null {
  const name = fileName.toLowerCase();
  if (name.endsWith(".ofx")) return "bank_statement";
  if (/(receber|recebimento|recebiveis|recebíveis)/i.test(name)) return "receivable_titles";
  if (/(pagar|pagamento|pagaveis|pagáveis)/i.test(name)) return "payable_titles";
  return null;
}

function dataIntakeType(role: FinancialDocumentRole): string {
  return role === "bank_statement" ? "financial_support"
    : role === "supporting_document" ? "other" : "spreadsheet";
}

function formatCompetence(value: string): string {
  if (!value) return "Competência não definida";
  const [year, month] = value.split("-");
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

export function CicloMensalView({
  organizationId,
  canWrite,
  onProcessFile,
  competence
}: {
  organizationId: string;
  canWrite: boolean;
  onProcessFile: ProcessHandler;
  /** Competência (`YYYY-MM`) do Ciclo Mensal transversal; `null` = sem recorte de um mês. */
  competence?: string | null;
}) {
  const [selectedFiles, setSelectedFiles] = useState<CycleFile[]>([]);
  const [documents, setDocuments] = useState<CycleDocument[]>([]);
  const [importedStatements, setImportedStatements] = useState<CycleImportedStatement[]>([]);
  const [localFiles, setLocalFiles] = useState<Record<string, File>>({});
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [processingId, setProcessingId] = useState("");
  const [competenceFilter, setCompetenceFilter] = useState("");
  // O período do topo atravessa até aqui: trocar o Ciclo Mensal recorta os
  // documentos; ajuste manual local vale até o período mudar de novo.
  useEffect(() => { setCompetenceFilter(competence ?? ""); }, [competence]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/data-intake?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || payload.error || "Não foi possível carregar os documentos.");
      setDocuments((Array.isArray(payload.documents) ? payload.documents : [])
        .filter((doc: CycleDocument) => Boolean(doc.financial_competence && doc.financial_document_role)));
      setImportedStatements(Array.isArray(payload.importedStatements) ? payload.importedStatements : []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao carregar os documentos do fechamento.");
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleDocuments = useMemo(() => {
    if (!competenceFilter) return documents;
    return documents.filter(doc => doc.financial_competence?.startsWith(competenceFilter));
  }, [documents, competenceFilter]);

  // Mesmo padrão de pastas da importação de extratos: mês → banco mapeado.
  const monthFolders = useMemo(
    () => groupCycleDocuments(visibleDocuments, importedStatements),
    [visibleDocuments, importedStatements]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const next = Array.from(files).map(file => ({
      file,
      role: detectRole(file.name),
      competence: detectCompetence(file.name)
    }));
    setSelectedFiles(current => [...current, ...next]);
    setError("");
    setNotice("");
  }, []);

  function updateFile(index: number, patch: Partial<Pick<CycleFile, "role" | "competence">>) {
    setSelectedFiles(current => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  async function uploadFiles() {
    if (uploading || !selectedFiles.length) return;
    const invalid = selectedFiles.find(item =>
      !item.role || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(item.competence) ||
      !item.file.size || item.file.size > 10 * 1024 * 1024
    );
    if (invalid) {
      setError(`Revise ${invalid.file.name}: informe a competência e a classificação, e confira o limite de 10 MiB.`);
      return;
    }

    setUploading(true);
    setError("");
    setNotice("");
    const failed: CycleFile[] = [];
    const uploaded: CycleDocument[] = [];
    const fileMap: Record<string, File> = {};

    for (const item of selectedFiles) {
      try {
        const documentType = dataIntakeType(item.role!);
        const description = `Documento do fechamento mensal · ${ROLE_LABELS[item.role!]}`;
        const metadata = {
          organizationId,
          fileName: item.file.name,
          fileSize: item.file.size,
          documentType,
          description,
          financialCompetence: item.competence,
          financialDocumentRole: item.role
        };
        const intentResponse = await fetch("/api/data-intake/upload-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(metadata)
        });
        const intent = await intentResponse.json();
        if (!intentResponse.ok) throw new Error(intent.message || intent.error || "Falha ao iniciar o envio.");

        const supabase = createSupabaseBrowserClient();
        const { error: storageError } = await supabase.storage
          .from("rsbuild-data-intake")
          .uploadToSignedUrl(intent.path, intent.token, item.file, {
            contentType: intent.mediaType,
            upsert: false
          });
        if (storageError) throw new Error("O armazenamento privado não recebeu o arquivo.");

        const completeResponse = await fetch("/api/data-intake/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId,
            path: intent.path,
            fileName: item.file.name,
            documentType,
            description,
            financialCompetence: item.competence,
            financialDocumentRole: item.role
          })
        });
        const complete = await completeResponse.json();
        if (!completeResponse.ok) throw new Error(complete.message || complete.error || "Falha ao registrar o documento.");
        uploaded.push(complete.document as CycleDocument);
        fileMap[complete.document.id] = item.file;
      } catch (cause) {
        failed.push(item);
        const message = cause instanceof Error ? cause.message : "Erro desconhecido";
        setError(current => current ? `${current} · ${item.file.name}: ${message}` : `${item.file.name}: ${message}`);
      }
    }

    if (uploaded.length) {
      setDocuments(current => [...uploaded, ...current.filter(doc => !uploaded.some(item => item.id === doc.id))]);
      setLocalFiles(current => ({ ...current, ...fileMap }));
      setNotice(`${uploaded.length} documento(s) registrado(s) na Central de Documentos e vinculados à competência. O processamento financeiro continua separado e exige confirmação.`);
    }
    setSelectedFiles(failed);
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function processDocument(document: CycleDocument) {
    if (!document.financial_document_role || processingId) return;
    // OFX sem banco/conta mapeada não processa (o servidor recusa igual):
    // cadastre a conta do banco antes, senão o lote nasce sem destino.
    if (document.financial_document_role === "bank_statement" &&
        (document.bank_mapping_status === "unmapped" ||
         (!document.bank_folder && !document.bank_account_id))) {
      setError("Banco não mapeado: cadastre a conta deste banco no workspace para processar o OFX.");
      return;
    }
    setProcessingId(document.id);
    setError("");
    try {
      let file = localFiles[document.id];
      if (!file) {
        const response = await fetch(`/api/data-intake/${encodeURIComponent(document.id)}/download?organizationId=${encodeURIComponent(organizationId)}&purpose=process`, { cache: "no-store" });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.message || "Não foi possível recuperar o documento original.");
        }
        const blob = await response.blob();
        file = new File([blob], document.original_filename, { type: document.media_type });
      }
      if (document.financial_document_role === "supporting_document") {
        throw new Error("Documento de apoio permanece na Central de Documentos e não gera lançamentos financeiros.");
      }
      await onProcessFile(file, document.financial_document_role);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao abrir o fluxo de processamento.");
    } finally {
      setProcessingId("");
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Fechamento</h1>
          <p>Exporte o retorno no formato Omie e reúna os documentos de cada competência.</p>
        </div>
      </div>

      <ReturnSpreadsheetPanel organizationId={organizationId} />

      <PageHelpBanner
        storageKey="ciclo-mensal"
        title="Fechamento mensal"
        tips={[
          "Cada arquivo recebe sua própria competência e classificação; a detecção pelo nome é apenas uma sugestão editável.",
          "Extratos seguem para Importações, com prévia e confirmação antes da persistência.",
          "Planilhas de títulos seguem para mapeamento, conciliação e aprovação humana.",
          "O arquivo original permanece na Central de Documentos privada, com verificação de integridade, autoria e histórico."
        ]}
      />

      <section className="panel" style={{ display: "grid", gap: 16 }}>
        {canWrite && <div
          onDrop={event => { event.preventDefault(); setDragOver(false); if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files); }}
          onDragOver={event => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={event => { event.preventDefault(); setDragOver(false); }}
          style={{
            border: dragOver ? "2px dashed var(--rsbuild-terracotta)" : "2px dashed var(--border)",
            borderRadius: 12, padding: "30px 18px", textAlign: "center",
            background: dragOver ? "var(--rsbuild-terracotta-light, #fff5f0)" : "transparent"
          }}
        >
          <div style={{ fontSize: 34, marginBottom: 8 }}>⇧</div>
          <h3 style={{ margin: "0 0 6px" }}>Adicionar documentos do fechamento</h3>
          <p style={{ color: "var(--muted-foreground)", fontSize: 13, margin: "0 0 12px" }}>
            OFX, CSV, XLSX e XLS · até 10 MiB por arquivo · armazenamento privado
          </p>
          <input ref={fileInputRef} type="file" multiple accept=".ofx,.csv,.xlsx,.xls" hidden
            onChange={event => { if (event.target.files?.length) addFiles(event.target.files); event.target.value = ""; }} />
          <button type="button" className="secondary-button" onClick={() => fileInputRef.current?.click()}>
            Selecionar documentos
          </button>
        </div>}

        {canWrite && selectedFiles.length > 0 && (
          <div style={{ display: "grid", gap: 10 }}>
            <strong>Revisar antes do envio ({selectedFiles.length})</strong>
            {selectedFiles.map((item, index) => (
              <article key={`${item.file.name}-${index}`} style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.4fr) repeat(2,minmax(150px,1fr)) auto", gap: 10, alignItems: "end", border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", overflowWrap: "anywhere", fontSize: 12 }}>{item.file.name}</strong>
                  <span style={{ color: "var(--muted)", fontSize: 10 }}>{(item.file.size / 1024 / 1024).toFixed(2)} MiB</span>
                </div>
                <label style={{ display: "grid", gap: 4, fontSize: 11 }}>
                  Competência
                  <input type="month" value={item.competence} onChange={event => updateFile(index, { competence: event.target.value })} />
                </label>
                <label style={{ display: "grid", gap: 4, fontSize: 11 }}>
                  Classificação
                  <select value={item.role ?? ""} onChange={event => updateFile(index, { role: (event.target.value || null) as FinancialDocumentRole | null })}>
                    <option value="">Selecione...</option>
                    <option value="bank_statement">Extrato bancário</option>
                    <option value="receivable_titles">Títulos a receber</option>
                    <option value="payable_titles">Títulos a pagar</option>
                    <option value="supporting_document">Documento de apoio</option>
                  </select>
                </label>
                <button type="button" className="text-button" onClick={() => setSelectedFiles(current => current.filter((_, i) => i !== index))}>Remover</button>
              </article>
            ))}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="secondary-button" disabled={uploading} onClick={() => setSelectedFiles([])}>Limpar seleção</button>
              <button type="button" className="primary-button" disabled={uploading} onClick={() => void uploadFiles()}>
                {uploading ? "Enviando documentos..." : "Registrar documentos do fechamento"}
              </button>
            </div>
          </div>
        )}

        {notice && <p role="status" style={{ margin: 0, color: "var(--green-text,#047857)", fontSize: 12 }}>{notice}</p>}
        {error && <p role="alert" style={{ margin: 0, color: "var(--red,#B91C1C)", fontSize: 12 }}>{error}</p>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 10, flexWrap: "wrap" }}>
          <div>
            <strong>Documentos registrados</strong>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 11 }}>Organizados em pastas mês → banco, como na importação de extratos. O upload não cria lançamentos; OFX já importado fica arquivado e não processa de novo.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ display: "grid", gap: 3, fontSize: 10 }}>Competência
              <input type="month" value={competenceFilter} onChange={event => setCompetenceFilter(event.target.value)} />
            </label>
            <button type="button" className="secondary-button" disabled={loading} onClick={() => void refresh()}>{loading ? "Atualizando..." : "Atualizar"}</button>
          </div>
        </div>

        {loading ? <p style={{ color: "var(--muted)", fontSize: 12 }}>Carregando documentos...</p> : monthFolders.length === 0 ? (
          <div style={{ padding: 20, textAlign: "center", border: "1px dashed var(--border)", borderRadius: 8, color: "var(--muted)", fontSize: 12 }}>
            Nenhum documento registrado para esta competência.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {monthFolders.map((monthFolder, monthIndex) => (
              <details key={monthFolder.month} open={monthIndex === 0}
                style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
                <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 700, minHeight: 32 }}>
                  📁 {formatCompetence(monthFolder.month)} · {monthFolder.total} documento(s)
                </summary>
                <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  {monthFolder.banks.map(bankFolder => (
                    <details key={bankFolder.bank} open
                      style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px" }}>
                      <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 600, minHeight: 28 }}>
                        📁 {bankFolder.bank} · {bankFolder.entries.length}
                        {!bankFolder.mapped && " — cadastre a conta do banco para rotear o OFX"}
                      </summary>
                      <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                        {bankFolder.entries.map(entry => {
                          const document = entry.document;
                          const archived = entry.alreadyImported || entry.unmappedAccount ||
                            document.financial_document_role === "supporting_document";
                          return (
                            <article key={document.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ display: "block", fontSize: 12, overflowWrap: "anywhere" }}>{document.original_filename}</strong>
                                <span style={{ display: "block", marginTop: 4, color: "var(--muted)", fontSize: 10 }}>
                                  {document.financial_document_role ? ROLE_LABELS[document.financial_document_role] : "Documento"}
                                  {entry.accountName ? ` · conta ${entry.accountName}` : ""}
                                  {" · "}{CYCLE_STATUS_LABELS[document.status] ?? document.status}
                                  {entry.alreadyImported
                                    ? ` · já importado (${entry.importedMovements ?? 0} movimento(s) na base) — arquivado, sem reprocessar`
                                    : ""}
                                  {entry.duplicates ? ` · ${entry.duplicates} cópia(s) idêntica(s) recolhida(s)` : ""}
                                  {entry.unmappedAccount
                                    ? " · banco não mapeado — cadastre a conta deste banco no workspace para processar"
                                    : ""}
                                </span>
                              </div>
                              {canWrite && <button type="button" className={archived ? "secondary-button" : "primary-button"}
                                disabled={processingId === document.id || archived}
                                title={entry.alreadyImported
                                  ? "Extrato já importado e arquivado na pasta do banco: processar de novo duplicaria movimentos"
                                  : entry.unmappedAccount
                                    ? "Banco não mapeado: cadastre a conta deste banco no workspace para processar o OFX"
                                    : archived ? "Documento de apoio: arquivado, sem etapa de processamento" : "Abrir etapa de validação"}
                                onClick={() => void processDocument(document)}>
                                {processingId === document.id ? "Abrindo..." : entry.alreadyImported ? "Já importado" : entry.unmappedAccount ? "Cadastre a conta" : archived ? "Arquivado" : "Processar"}
                              </button>}
                            </article>
                          );
                        })}
                      </div>
                    </details>
                  ))}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
