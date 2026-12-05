"use client";

import { useState, useRef, useCallback } from "react";
import { PageHelpBanner } from "@/app/components/shell/page-help-banner";

interface CycleFile {
  file: File;
  type: "extrato" | "titulo_receber" | "titulo_pagar" | "outro";
  cycle: string;
}

interface UploadResult {
  uploaded: Array<{ path: string; type: string; fileName: string; cycle: string }>;
  errors: string[];
  summary: {
    total: number;
    uploaded: number;
    failed: number;
  };
}

export function CicloMensalView({ organizationId }: { organizationId: string }) {
  const [selectedFiles, setSelectedFiles] = useState<CycleFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const classifyFile = useCallback((file: File): CycleFile => {
    const name = file.name.toLowerCase();
    
    // Detectar ciclo pelo nome
    const monthYearMatch = name.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[_-]?\s*(\d{4})/i);
    const yearMonthMatch = name.match(/(\d{4})[_-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
    
    let cycle = "";
    if (monthYearMatch) {
      const monthMap: Record<string, string> = {
        jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
        jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
      };
      cycle = `${monthYearMatch[2]}_${monthMap[monthYearMatch[1].toLowerCase()]}`;
    } else if (yearMonthMatch) {
      const monthMap: Record<string, string> = {
        jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
        jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
      };
      cycle = `${yearMonthMatch[1]}_${monthMap[yearMonthMatch[2].toLowerCase()]}`;
    } else {
      const now = new Date();
      cycle = `${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, "0")}`;
    }

    // Classificar por extensão e nome
    let type: CycleFile["type"] = "outro";
    if (name.endsWith(".ofx")) {
      type = "extrato";
    } else if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      if (name.includes("receber") || name.includes("receb")) {
        type = "titulo_receber";
      } else if (name.includes("pagar") || name.includes("pag")) {
        type = "titulo_pagar";
      } else {
        type = "titulo_receber";
      }
    }

    return { file, type, cycle };
  }, []);

  const handleFiles = useCallback((files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const classified = fileArray.map(classifyFile);
    setSelectedFiles((prev) => [...prev, ...classified]);
  }, [classifyFile]);

  const removeFile = useCallback((index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  }, [handleFiles]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
  }, []);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
      e.target.value = "";
    }
  }, [handleFiles]);

  const uploadFiles = useCallback(async () => {
    if (!selectedFiles.length) return;

    setUploading(true);
    setError("");
    setResult(null);

    try {
      const formData = new FormData();
      formData.append("organizationId", organizationId);
      
      // Usar ciclo do primeiro arquivo ou detectar automaticamente
      const cycle = selectedFiles[0]?.cycle;
      if (cycle) {
        formData.append("cycle", cycle);
      }

      selectedFiles.forEach(({ file }) => {
        formData.append("files", file);
      });

      const response = await fetch("/api/cycle-upload", {
        method: "POST",
        body: formData
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Falha no upload");
      }

      setResult(data);
      setSelectedFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro desconhecido");
    } finally {
      setUploading(false);
    }
  }, [selectedFiles]);

  const getTypeLabel = (type: CycleFile["type"]) => {
    switch (type) {
      case "extrato": return "Extrato Bancário";
      case "titulo_receber": return "Título a Receber";
      case "titulo_pagar": return "Título a Pagar";
      default: return "Não reconhecido";
    }
  };

  const getTypeColor = (type: CycleFile["type"]) => {
    switch (type) {
      case "extrato": return "#3b82f6";
      case "titulo_receber": return "#10b981";
      case "titulo_pagar": return "#f59e0b";
      default: return "#6b7280";
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ENTRADA DE DADOS</div>
          <h1>Importar Ciclo Mensal</h1>
          <p>Arraste múltiplos arquivos (extratos e títulos) para organizar por ciclo e tipo.</p>
        </div>
      </div>

      <PageHelpBanner
        storageKey="ciclo-mensal"
        title="Guia: Importação de Ciclo Mensal"
        tips={[
          "Arraste arquivos OFX (extratos) e XLSX/XLS (títulos) para a área de upload.",
          "O sistema detecta automaticamente o ciclo (mês/ano) pelo nome do arquivo.",
          "Arquivos são organizados por tipo: extratos bancários, títulos a receber e títulos a pagar.",
          "Após o upload, use a tela de Importações para processar cada arquivo individualmente."
        ]}
      />

      <section className="panel">
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          style={{
            border: dragOver ? "2px dashed var(--rsbuild-terracotta)" : "2px dashed var(--border)",
            borderRadius: "12px",
            padding: "40px 20px",
            textAlign: "center",
            background: dragOver ? "var(--rsbuild-terracotta-light, #fff5f0)" : "transparent",
            transition: "all 0.2s ease",
            cursor: "pointer"
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <div style={{ fontSize: "48px", marginBottom: "16px" }}>📁</div>
          <h3 style={{ marginBottom: "8px" }}>
            {dragOver ? "Solte os arquivos aqui" : "Arraste arquivos ou clique para selecionar"}
          </h3>
          <p style={{ color: "var(--muted-foreground)", fontSize: "14px", marginBottom: "16px" }}>
            Formatos suportados: OFX, XLSX, XLS · Tamanho máximo: 10 MB por arquivo
          </p>
          <button type="button" className="secondary-button">
            Selecionar arquivos
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".ofx,.xlsx,.xls"
            onChange={handleFileInput}
            style={{ display: "none" }}
          />
        </div>

        {selectedFiles.length > 0 && (
          <div style={{ marginTop: "24px" }}>
            <h4 style={{ marginBottom: "12px" }}>Arquivos selecionados ({selectedFiles.length})</h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {selectedFiles.map((cf, index) => (
                <div
                  key={index}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    background: "var(--background)"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: 1 }}>
                    <span
                      style={{
                        padding: "4px 8px",
                        borderRadius: "4px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "white",
                        backgroundColor: getTypeColor(cf.type)
                      }}
                    >
                      {getTypeLabel(cf.type)}
                    </span>
                    <div>
                      <div style={{ fontWeight: "500" }}>{cf.file.name}</div>
                      <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
                        {(cf.file.size / 1024 / 1024).toFixed(2)} MB · Ciclo: {cf.cycle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => removeFile(index)}
                    style={{ color: "var(--destructive)" }}
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>

            <div style={{ marginTop: "16px", display: "flex", gap: "12px" }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setSelectedFiles([])}
                disabled={uploading}
              >
                Limpar tudo
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={uploadFiles}
                disabled={uploading || !selectedFiles.length}
              >
                {uploading ? "Enviando..." : "Enviar para processamento"}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div style={{ marginTop: "16px", padding: "12px", backgroundColor: "var(--destructive-light)", borderRadius: "8px", color: "var(--destructive)" }}>
            <strong>Erro:</strong> {error}
          </div>
        )}

        {result && (
          <div style={{ marginTop: "16px", padding: "16px", backgroundColor: "var(--success-light)", borderRadius: "8px" }}>
            <h4 style={{ marginBottom: "8px", color: "var(--success)" }}>Upload concluído</h4>
            <p style={{ marginBottom: "8px" }}>
              <strong>{result.summary.uploaded}</strong> arquivo(s) enviado(s) com sucesso
              {result.summary.failed > 0 && (
                <span style={{ color: "var(--warning)" }}>
                  {" "}· <strong>{result.summary.failed}</strong> com erro
                </span>
              )}
            </p>
            {result.uploaded.length > 0 && (
              <div style={{ fontSize: "14px", color: "var(--muted-foreground)" }}>
                <strong>Arquivos enviados:</strong>
                <ul style={{ marginTop: "4px", paddingLeft: "20px" }}>
                  {result.uploaded.map((u, i) => (
                    <li key={i}>{u.fileName} ({u.type})</li>
                  ))}
                </ul>
              </div>
            )}
            {result.errors.length > 0 && (
              <div style={{ marginTop: "12px", fontSize: "14px", color: "var(--destructive)" }}>
                <strong>Erros:</strong>
                <ul style={{ marginTop: "4px", paddingLeft: "20px" }}>
                  {result.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <p style={{ marginTop: "12px", fontSize: "14px", color: "var(--muted-foreground)" }}>
              Próximo passo: vá em "Importações" para processar cada arquivo individualmente.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
