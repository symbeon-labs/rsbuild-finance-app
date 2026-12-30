"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DataIntakeDocumentType, FinancialDocumentRole } from "@/lib/data-intake-validation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { guardStatementImport, inspectStatement, routeStatementToFolder } from "@/lib/import-guard";
import { canonicalKnownBankFolder, UNMAPPED_BANK_LABEL } from "@/lib/document-bank-folder";
import { ensureMonthFolder, visibleDocumentMonths } from "@/lib/document-month-folder";
import { decodeImportText } from "@/lib/finance";

type DocumentItem = {
  id: string;
  origin_module: string;
  document_type: DataIntakeDocumentType;
  status: "received" | "under_review" | "accepted" | "rejected";
  original_filename: string;
  media_type: string;
  file_size_bytes: number;
  file_sha256: string;
  description: string | null;
  financial_competence: string | null;
  financial_document_role: FinancialDocumentRole | null;
  uploaded_at: string;
  /** Banco da pasta persistido no servidor (lote 5); leitura nunca re-deriva do nome do arquivo. */
  bank_folder?: string | null;
  bank_account_id?: string | null;
  bank_mapping_status?: "mapped" | "unmapped" | null;
};

const TYPES: Array<[DataIntakeDocumentType, string]> = [
  ["financial_support", "Documento de apoio financeiro"],
  ["invoice", "Nota fiscal"],
  ["boleto", "Boleto"],
  ["receipt", "Comprovante"],
  ["contract", "Contrato"],
  ["spreadsheet", "Planilha"],
  ["other", "Outro documento"]
];

const STATUS: Record<DocumentItem["status"], string> = {
  received: "Recebido",
  under_review: "Em análise",
  accepted: "Verificado",
  rejected: "Requer revisão"
};

const FINANCIAL_ROLE_LABELS: Record<string, string> = {
  bank_statement: "Extrato bancário",
  receivable_titles: "Títulos a receber",
  payable_titles: "Títulos a pagar",
  supporting_document: "Documento de apoio"
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type ImportedStatement = { batchId: string; accountId: string | null; accountName: string | null; institution: string; bankCode: string; bankFolder: string | null; bankMappingStatus: "mapped" | "unmapped"; fileName: string | null; fileSha256: string | null; hasOriginalFile: boolean; movements: number; periodStart: string; periodEnd: string; competence: string };

export function DataIntakePanel({ organizationId, canWrite }: { organizationId: string; canWrite: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const routeMonthRef = useRef<string | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [importedStatements, setImportedStatements] = useState<ImportedStatement[]>([]);
  // Documentos = só OFX bancário (regra JX, lote 5): tipo/role fixos.
  const documentType: DataIntakeDocumentType = "financial_support";
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewingId, setReviewingId] = useState("");
  const [folder, setFolder] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [newFolder, setNewFolder] = useState("");
  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [openBank, setOpenBank] = useState<string>("");
  // localStorage escopado por organização (lote 5): pasta apagada/renomeada
  // num workspace não esconde nem renomeia no outro, mesmo navegador.
  const deletedFoldersKey = `rsbuild-deleted-folders:${organizationId}`;
  const folderNamesKey = `rsbuild-folder-names:${organizationId}`;
  const [deletedFolders, setDeletedFolders] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(deletedFoldersKey) ?? "[]"); } catch { return []; } });
  const [folderNames, setFolderNames] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(folderNamesKey) ?? "{}"); } catch { return {}; } });
  const [mappedBanks, setMappedBanks] = useState<string[]>([]);
  const renameFolder = (key: string, current: string) => {
    const name = window.prompt("Novo nome da pasta:", current)?.trim();
    if (!name) return;
    const next = { ...folderNames, [key]: name };
    setFolderNames(next); localStorage.setItem(folderNamesKey, JSON.stringify(next));
  };
  const deleteMonthFolder = (month: string) => {
    if (!window.confirm("Apagar esta pasta do mês? Os arquivos arquivados não são excluídos.")) return;
    const next = Array.from(new Set([...deletedFolders, month]));
    setDeletedFolders(next); localStorage.setItem(deletedFoldersKey, JSON.stringify(next));
    setExtraFolders(f => f.filter(m => m !== month));
    if (folder === month) setFolder(new Date().toISOString().slice(0, 7));
  };
  // Banco do documento vem do persistido (bank_folder) ou do extrato
  // importado com o mesmo hash (conta mapeada). Nome do arquivo nunca
  // decide pasta na leitura; sem vínculo, null = não mapeado sinalizado.
  const bankOf = (doc: DocumentItem): string | null =>
    canonicalKnownBankFolder(doc.bank_folder) ??
    importedStatements.find(st => st.fileSha256 && st.fileSha256 === doc.file_sha256)?.bankFolder ??
    null;
  const statementBank = (st: ImportedStatement) => st.bankFolder;
  // Com arquivo original arquivado, o documento já conta na pasta: o extrato
  // refletido só entra na contagem quando o arquivo não existe (sem duplicar).
  const statementsIn = (bank: string, month: string) => importedStatements.filter(st => !st.hasOriginalFile && st.competence === month && statementBank(st) === bank);
  const docsIn = (bank: string, month: string) => documents.filter(d => (d.financial_competence ?? d.uploaded_at).slice(0, 7) === month && bankOf(d) === bank);
  // Extrato de mês ainda sem pasta: a pasta do mês nasce ao arquivar e o
  // arquivo cai na pasta do banco dentro dela. Mês apagado antes volta.
  const ensureFolder = (month: string) => {
    const next = ensureMonthFolder({ extraFolders, deletedFolders }, month);
    setExtraFolders(next.extraFolders);
    setDeletedFolders(next.deletedFolders);
    try { localStorage.setItem(deletedFoldersKey, JSON.stringify(next.deletedFolders)); } catch {}
    setFolder(month);
    return next.created;
  };
  const BANK_FOLDERS = Array.from(new Set([
    ...mappedBanks,
    // Extrato já importado sempre aparece na pasta do seu banco mapeado.
    // Não mapeado NÃO vira pasta ("Outros" fantasma): vai para a lista
    // sinalizada abaixo, com ação de cadastro da conta.
    ...importedStatements.map(st => statementBank(st)).filter((b): b is string => Boolean(b)),
    ...documents.map(d => bankOf(d)).filter((b): b is string => Boolean(b))
  ])).sort();
  const unmappedIn = (month: string) => ({
    docs: documents.filter(d => (d.financial_competence ?? d.uploaded_at).slice(0, 7) === month && bankOf(d) === null),
    statements: importedStatements.filter(st => !st.hasOriginalFile && st.competence === month && statementBank(st) === null)
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/data-intake?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || payload.error || "Não foi possível carregar os documentos.");
      const docs: DocumentItem[] = Array.isArray(payload.documents) ? payload.documents : [];
      // Banco persistido do documento (colunas do lote 5). Se a leitura
      // falhar, o vínculo por hash com o extrato importado ainda resolve.
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: bankRows } = await supabase
          .from("organization_documents")
          .select("id, bank_folder, bank_account_id, bank_mapping_status")
          .eq("organization_id", organizationId);
        const byId = new Map((bankRows ?? []).map((row: any) => [row.id, row]));
        for (const doc of docs) Object.assign(doc, byId.get(doc.id) ?? {});
      } catch { /* mantém vínculo por hash */ }
      setDocuments(docs);
      setImportedStatements(Array.isArray(payload.importedStatements) ? payload.importedStatements : []);
      try {
        const accountsResponse = await fetch(`/api/financial-accounts?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
        const accountsPayload = await accountsResponse.json();
        const banks = Array.from(new Set((Array.isArray(accountsPayload.accounts) ? accountsPayload.accounts : [])
          .map((account: { institution?: string; bank_code?: string }) =>
            canonicalKnownBankFolder(account.institution) ?? canonicalKnownBankFolder(account.bank_code))
          .filter(Boolean))).sort() as string[];
        setMappedBanks(banks);
      } catch { setMappedBanks([]); }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao carregar documentos.");
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function reviewDocument(documentId: string, status: "under_review" | "accepted" | "rejected") {
    setReviewingId(documentId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/data-intake/${encodeURIComponent(documentId)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, status })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const messages: Record<string, string> = {
          invalid_document_transition: "O documento mudou de estado. Atualize a lista e tente novamente.",
          document_not_found: "Documento não encontrado nesta organização.",
          insufficient_role: "Seu perfil não permite revisar documentos.",
          organization_access_denied: "Você não tem acesso a esta organização."
        };
        throw new Error(messages[payload.error] || payload.message || payload.error || "Não foi possível atualizar a revisão.");
      }
      setNotice(status === "under_review" ? "Documento encaminhado para análise." : status === "accepted" ? "Documento aceito." : "Documento rejeitado.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao atualizar documento.");
    } finally {
      setReviewingId("");
    }
  }


  async function upload(file?: File) {
    if (!file) return;
    routeMonthRef.current = null;
    let createdMonthFolder = false;
    let routedBank = "";
    if (!/\.ofx$/i.test(file.name)) {
      setError("Documentos guarda só OFX bancário. NF, contrato, PDF e planilha não entram nesta pasta.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
      const text = decodeImportText(bytes);
      const route = routeStatementToFolder(inspectStatement(file.name, text), mappedBanks);
      if (!route.ok) { setError(route.error!); if (inputRef.current) inputRef.current.value = ""; return; }
      if (route.month) routeMonthRef.current = route.month;
      if (route.bank) setOpenBank(route.bank);
      const guard = guardStatementImport({ fileName: file.name, text, folderBank: route.bank!, folderMonth: route.month ?? folder, fileSha256: sha, existingSha256: documents.map(d => d.file_sha256) });
      if (!guard.ok) { setError(guard.errors.join(" ")); if (inputRef.current) inputRef.current.value = ""; return; }
      const p = guard.preview;
      const ok = window.confirm(`Confirmar importação?\nBanco: ${p.bankName}${p.accountId ? ` · conta ${p.accountId}` : ""}\nPasta destino: ${route.month ?? folder} › ${route.bank}\nPeríodo: ${p.periodStart} a ${p.periodEnd}\nMovimentos: ${p.count}\nEntradas: R$ ${p.totalIn.toFixed(2)} · Saídas: R$ ${p.totalOut.toFixed(2)} · Líquido: R$ ${p.net.toFixed(2)}`);
      if (!ok) { routeMonthRef.current = null; if (inputRef.current) inputRef.current.value = ""; return; }
      if (route.month) createdMonthFolder = ensureFolder(route.month);
      routedBank = route.bank ?? "";
      if (route.bank) setOpenBank(route.bank);
    }
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const intentResponse = await fetch("/api/data-intake/upload-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          fileName: file.name,
          fileSize: file.size,
          documentType,
          description,
          financialCompetence: `${routeMonthRef.current ?? folder}-01`,
          financialDocumentRole: "bank_statement"
        })
      });
      const intent = await intentResponse.json();
      if (!intentResponse.ok) {
        const message = intent.error === "file_too_large"
          ? "O arquivo excede o limite de 20 MiB."
          : intent.error === "unsupported_file_type"
            ? "Formato não suportado."
            : intent.message || "Não foi possível iniciar o envio.";
        throw new Error(message);
      }

      // Binary payload travels directly from the browser to private Supabase Storage.
      // This avoids Vercel Function request-body limits and keeps file bytes out of our API.
      const supabase = createSupabaseBrowserClient();
      const { error: uploadError } = await supabase.storage
        .from("rsbuild-data-intake")
        .uploadToSignedUrl(intent.path, intent.token, file, {
          contentType: intent.mediaType,
          upsert: false
        });
      if (uploadError) throw new Error("O armazenamento privado não conseguiu receber o arquivo.");

      const completeResponse = await fetch("/api/data-intake/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          path: intent.path,
          fileName: file.name,
          documentType,
          description,
          financialCompetence: `${routeMonthRef.current ?? folder}-01`,
          financialDocumentRole: "bank_statement"
        })
      });
      const payload = await completeResponse.json();
      if (!completeResponse.ok) {
        const messages: Record<string, string> = {
          duplicate_document: "Este arquivo já foi recebido nesta organização.",
          upload_intent_expired: "O prazo de envio expirou. Selecione o arquivo novamente.",
          upload_intent_mismatch: "Os dados do envio foram alterados. Inicie um novo envio.",
          document_already_finalized: "Este envio já foi finalizado. Atualize a lista de documentos.",
          unsupported_or_invalid_file: payload.message || "Formato ou conteúdo de arquivo inválido.",
          bank_account_unmapped: payload.message || "Banco sem conta mapeada neste workspace. Cadastre a conta antes de arquivar o OFX.",
          bank_statement_must_be_ofx: "Extrato bancário é só OFX.",
          document_registration_failed: "O arquivo foi enviado, mas não foi possível registrar seus metadados.",
          document_audit_failed: "Não foi possível concluir o registro de auditoria do documento."
        };
        throw new Error(messages[payload.error] || payload.message || "Não foi possível concluir o recebimento.");
      }
      setNotice(createdMonthFolder
        ? `Pasta do mês criada automaticamente e extrato arquivado em ${routeMonthRef.current} › ${routedBank || "banco"}.`
        : "Documento recebido e armazenado com segurança.");
      setDescription("");
      if (inputRef.current) inputRef.current.value = "";
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha no envio do documento.");
    } finally {
      // Reset even on failure so the same file can be selected and retried.
      if (inputRef.current) inputRef.current.value = "";
      setUploading(false);
    }
  }

  return (
    <section className="panel" style={{ marginTop: 18, padding: 18, display: "grid", gap: 14 }}>
      <div className="panel-heading">
        <div>
          <span className="dre-section-kicker">RECEBIMENTO E ARQUIVO DE DOCUMENTOS</span>
          <h2>Documentos · extratos OFX</h2>
          <p>Só OFX bancário, arquivado em mês › banco mapeado. Arquivo original privado, com origem e integridade registradas.</p>
        </div>
        <span className="subtle-tag">Armazenamento privado</span>
      </div>

      {canWrite && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10, alignItems: "end", padding: 14, border: "1px solid var(--border)", borderRadius: 10 }}>
          <label style={{ display: "grid", gap: 5, fontSize: 12, gridColumn: "span 2" }}>
            Observação (opcional)
            <input value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} placeholder="Ex.: extrato de novembro" />
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              ref={inputRef}
              type="file"
              accept=".ofx"
              style={{ display: "none" }}
              onChange={event => void upload(event.target.files?.[0])}
            />
            <button type="button" className="primary-button" disabled={uploading} onClick={() => inputRef.current?.click()}>
              {uploading ? "Enviando…" : "＋ Enviar OFX"}
            </button>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>Somente OFX bancário · até 20 MB</span>
          </div>
        </div>
      )}

      {notice && <p role="status" style={{ margin: 0, color: "var(--green-text,#047857)", fontSize: 12 }}>{notice}</p>}
      {error && <p role="alert" style={{ margin: 0, color: "var(--red,#B91C1C)", fontSize: 12 }}>{error}</p>}

      {(() => {
        const months = visibleDocumentMonths([...documents.map(d => d.financial_competence ?? d.uploaded_at), ...importedStatements.map(st => st.competence)], { extraFolders, deletedFolders });
        return (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {months.map(m => (
              <span key={m} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <button type="button" className={m === folder ? "primary-button" : "secondary-button"} onClick={() => setFolder(m)}>
                  📁 {folderNames[m] ?? new Date(`${m}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}
                </button>
                <button type="button" className="secondary-button" title="Renomear pasta" onClick={() => renameFolder(m, folderNames[m] ?? m)}>✏️</button>
                <button type="button" className="secondary-button" title="Apagar pasta do mês" onClick={() => deleteMonthFolder(m)}>🗑️</button>
              </span>
            ))}
            {canWrite && (
              <>
                <input type="month" value={newFolder} onChange={e => setNewFolder(e.target.value)} aria-label="Novo mês" />
                <button type="button" className="secondary-button" disabled={!newFolder} onClick={() => { ensureFolder(newFolder); setNewFolder(""); }}>
                  ＋ Criar pasta do mês
                </button>
              </>
            )}
          </div>
        );
      })()}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <strong style={{ fontSize: 12 }}>Pasta {new Date(`${folder}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })} · extratos OFX do mês</strong>
        <button type="button" className="secondary-button" onClick={() => void refresh()} disabled={loading}>{loading ? "Atualizando…" : "Atualizar"}</button>
      </div>

      {loading ? <p style={{ color: "var(--muted)", fontSize: 12 }}>Carregando documentos…</p> : (
        <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {BANK_FOLDERS.map(bank => (
            <button key={bank} type="button" className={bank === openBank ? "primary-button" : "secondary-button"} onClick={() => setOpenBank(bank === openBank ? "" : bank)}>
              📁 {folderNames[`${folder}:${bank}`] ?? bank} · {docsIn(bank, folder).length + statementsIn(bank, folder).length}
            </button>
          ))}
        </div>
        {documents.filter(d => (d.financial_competence ?? d.uploaded_at).slice(0, 7) === folder).length + importedStatements.filter(st => !st.hasOriginalFile && st.competence === folder).length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", border: "1px dashed var(--border)", borderRadius: 9, color: "var(--muted)", fontSize: 12 }}>
            {mappedBanks.length === 0
              ? "Nenhum banco mapeado neste workspace ainda. Cadastre as contas da organização para as pastas dos bancos aparecerem aqui."
              : "Nenhum extrato nesta pasta ainda. As pastas dos bancos mapeados já estão prontas: envie o OFX do mês."}
          </div>
        ) : !openBank && <p style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>Abra a pasta do banco para ver os arquivos do mês.</p>}
        {openBank && docsIn(openBank, folder).length + statementsIn(openBank, folder).length === 0 && (
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>Pasta {folderNames[`${folder}:${openBank}`] ?? openBank} vazia neste mês. Envie o OFX deste banco para arquivar aqui.</p>
        )}
        <div style={{ display: "grid", gap: 7 }}>
          {openBank && statementsIn(openBank, folder).map(st => (
            <article key={st.batchId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 11, border: "1px solid var(--border)", borderRadius: 8 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: "block", fontSize: 12 }}>Extrato importado · {st.accountName ?? st.bankFolder} · sem arquivo original arquivado</strong>
                <span style={{ display: "block", marginTop: 4, color: "var(--muted)", fontSize: 10 }}>
                  {st.fileName ? `${st.fileName} · ` : ""}{st.movements} movimentações · {new Date(`${st.periodStart}T12:00:00`).toLocaleDateString("pt-BR")} a {new Date(`${st.periodEnd}T12:00:00`).toLocaleDateString("pt-BR")} · já na base, sem duplicar
                </span>
              </div>
              <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 600, color: "var(--rsbuild-terracotta)" }}>Na conciliação</span>
            </article>
          ))}
          {documents.filter(d => openBank && bankOf(d) === openBank && (d.financial_competence ?? d.uploaded_at).slice(0, 7) === folder)
            .sort((a, b) => Number(b.original_filename.toLowerCase().endsWith(".ofx")) - Number(a.original_filename.toLowerCase().endsWith(".ofx")) || b.uploaded_at.localeCompare(a.uploaded_at))
            .map(document => (
            <article key={document.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 11, border: "1px solid var(--border)", borderRadius: 8 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: "block", fontSize: 12, overflowWrap: "anywhere" }}>{document.original_filename}</strong>
                <span style={{ display: "block", marginTop: 4, color: "var(--muted)", fontSize: 10 }}>
                  {TYPES.find(([value]) => value === document.document_type)?.[1] ?? "Documento"} · {document.origin_module.toUpperCase()} · {formatBytes(Number(document.file_size_bytes))} · {new Date(document.uploaded_at).toLocaleString("pt-BR")}
                </span>
                {document.financial_competence && (
                  <span style={{ display: "block", marginTop: 3, color: "var(--rsbuild-terracotta)", fontSize: 12, fontWeight: 600 }}>
                    Fechamento {new Date(`${document.financial_competence}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })} · {FINANCIAL_ROLE_LABELS[document.financial_document_role ?? ""] ?? "Documento financeiro"}
                  </span>
                )}
                {document.description && <span style={{ display: "block", marginTop: 3, color: "var(--muted)", fontSize: 10 }}>{document.description}</span>}
                <span
                  title={`Assinatura digital SHA-256: ${document.file_sha256}`}
                  style={{ display: "block", marginTop: 3, color: "var(--muted)", fontSize: 10 }}
                >
                  Status: {STATUS[document.status]} · Integridade verificada
                </span>
                {canWrite && document.status !== "accepted" && document.status !== "rejected" && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 9 }}>
                    {document.status === "received" ? (
                      <button type="button" className="secondary-button" disabled={reviewingId === document.id} onClick={() => void reviewDocument(document.id, "under_review")}>
                        {reviewingId === document.id ? "Atualizando…" : "Iniciar análise"}
                      </button>
                    ) : (
                      <>
                        <button type="button" className="primary-button" disabled={reviewingId === document.id} onClick={() => void reviewDocument(document.id, "accepted")}>
                          {reviewingId === document.id ? "Atualizando…" : "Aceitar"}
                        </button>
                        <button type="button" className="secondary-button" disabled={reviewingId === document.id} onClick={() => void reviewDocument(document.id, "rejected")}>
                          Rejeitar
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <a
                className="secondary-button"
                href={`/api/data-intake/${encodeURIComponent(document.id)}/download?organizationId=${encodeURIComponent(organizationId)}`}
                style={{ flexShrink: 0, textDecoration: "none", fontSize: 12, padding: "7px 10px" }}
              >Baixar</a>
            </article>
          ))}
        </div>
        {(() => {
          const unmapped = unmappedIn(folder);
          const total = unmapped.docs.length + unmapped.statements.length;
          if (!total) return null;
          return (
            <div role="alert" style={{ display: "grid", gap: 7, padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
              <strong style={{ fontSize: 12 }}>⚠ {UNMAPPED_BANK_LABEL} · {total} item(ns) neste mês</strong>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                Sem conta mapeada vinculada — nenhuma pasta foi inventada. Cadastre a conta do banco neste workspace e reimporte o OFX para arquivar na pasta certa.
              </span>
              {unmapped.statements.map(st => (
                <span key={`${st.batchId}-${st.competence}`} style={{ fontSize: 12 }}>
                  Extrato importado sem conta mapeada · {st.fileName ?? st.batchId} · {st.movements} movimentações
                </span>
              ))}
              {unmapped.docs.map(doc => (
                <span key={doc.id} style={{ fontSize: 12 }}>{doc.original_filename} · sem banco mapeado vinculado</span>
              ))}
            </div>
          );
        })()}
        </>
      )}
      <p style={{ margin: 0, color: "var(--muted)", fontSize: 10 }}>
        V1 preserva o arquivo original e registra integridade, autoria e histórico de recebimento. Extração automática e lançamento financeiro só ocorrerão em etapas posteriores, após revisão.
      </p>
    </section>
  );
}
