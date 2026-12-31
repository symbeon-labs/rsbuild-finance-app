/**
 * Modelos de planilha de exportação por empresa (última etapa do fluxo).
 *
 * A empresa sobe o modelo do ERP dela (.xlsx); o sistema detecta a linha
 * de cabeçalho e as colunas, propõe o mapeamento coluna -> campo do
 * registro permanente e preenche o modelo preservando o OOXML original
 * (abas, estilos, validações). Omie continua o modelo padrão embutido.
 * Gerar o arquivo nunca escreve no ERP; importar é ato do operador.
 */
import { createHash } from "node:crypto";
import {
  exactOmieAccountName,
  spreadsheetCounterpartyKey,
  isoToBrDate,
  readZipEntries,
  writeZipEntries,
  type ReturnDecisionItem,
  type ReturnSide,
} from "./omie/return-spreadsheet";

export const EXPORT_FIELDS = [
  "counterpartyName", "counterpartyDoc", "category", "bankAccount",
  "amount", "issueDate", "registrationDate", "dueDate", "forecastDate",
  "settlementDate", "settlementAmount", "interest", "fine", "discount",
  "reconciliationDate", "observation", "documentType", "documentNumber",
  "installmentNumber", "installmentCount", "integrationCode",
] as const;
export type ExportField = (typeof EXPORT_FIELDS)[number];

export const EXPORT_FIELD_LABELS: Record<ExportField, string> = {
  counterpartyName: "Fornecedor/Cliente",
  counterpartyDoc: "CPF/CNPJ da contraparte",
  category: "Categoria",
  bankAccount: "Conta Corrente",
  amount: "Valor da Conta",
  issueDate: "Data de Emissão",
  registrationDate: "Data de Registro",
  dueDate: "Data de Vencimento",
  forecastDate: "Data de Previsão",
  settlementDate: "Data do Pagamento/Recebimento",
  settlementAmount: "Valor do Pagamento/Recebimento",
  interest: "Juros", fine: "Multa", discount: "Desconto",
  reconciliationDate: "Data de Conciliação",
  observation: "Observações",
  documentType: "Tipo de Documento",
  documentNumber: "Número do Documento",
  installmentNumber: "Parcela",
  installmentCount: "Total de Parcelas",
  integrationCode: "Código de Integração",
};

const SYNONYMS: Record<ExportField, string[]> = {
  counterpartyName: ["fornecedor", "cliente", "contraparte", "favorecido", "pagador", "recebedor", "nome"],
  counterpartyDoc: ["cpf", "cnpj", "cpf cnpj", "documento contraparte"],
  category: ["categoria", "plano de contas", "natureza", "classificacao"],
  bankAccount: ["conta corrente", "conta", "banco", "conta bancaria"],
  amount: ["valor da conta", "valor", "valor titulo", "valor do titulo", "montante"],
  issueDate: ["data de emissao", "emissao"],
  registrationDate: ["data de registro", "registro", "data lancamento", "lancamento"],
  dueDate: ["data de vencimento", "vencimento"],
  forecastDate: ["data de previsao", "previsao"],
  settlementDate: ["data do pagamento", "data de pagamento", "data do recebimento", "data de recebimento", "data baixa", "baixa"],
  settlementAmount: ["valor do pagamento", "valor de pagamento", "valor do recebimento", "valor recebido", "valor pago", "valor baixado"],
  interest: ["juros"], fine: ["multa"], discount: ["desconto"],
  reconciliationDate: ["data de conciliacao", "conciliacao"],
  observation: ["observacoes", "observacao", "historico", "descricao"],
  documentType: ["tipo de documento", "tipo documento", "especie"],
  documentNumber: ["numero do documento", "numero documento", "documento", "nf", "nota"],
  installmentNumber: ["parcela"], installmentCount: ["total de parcelas", "parcelas", "qtd parcelas"],
  integrationCode: ["codigo de integracao", "codigo integracao", "id externo", "referencia"],
};

export function normalizeHeader(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/\*/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

export type TemplateColumn = {
  /** Letra da coluna no modelo (A, B, ...). */
  letter: string;
  header: string;
  required: boolean;
  /** Campo proposto/confirmado; null = coluna não preenchida. */
  field: ExportField | null;
};

export type DetectedTemplate = {
  sheetName: string;
  headerRow: number;
  columns: TemplateColumn[];
  unmappedRequired: string[];
};

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function sharedStrings(entries: { name: string; data: Buffer }[]): string[] {
  const entry = entries.find((e) => e.name === "xl/sharedStrings.xml");
  if (!entry) return [];
  const xml = entry.data.toString("utf8");
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((si) =>
    [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
      .map((t) => decodeXml(t[1])).join(""));
}

function firstSheet(entries: { name: string; data: Buffer }[]) {
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!sheets.length) throw new Error("modelo_invalido: nenhuma aba encontrada");
  return sheets[0];
}

type ParsedCell = { letter: string; text: string };

function parseRows(xml: string, strings: string[]): Map<number, ParsedCell[]> {
  const rows = new Map<number, ParsedCell[]>();
  for (const rowMatch of xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: ParsedCell[] = [];
    for (const cell of rowMatch[2].matchAll(
      /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[2] ?? "";
      const inner = cell[3] ?? "";
      let text = "";
      if (/t="s"/.test(attrs)) {
        const idx = Number(/<v>(\d+)<\/v>/.exec(inner)?.[1] ?? -1);
        text = strings[idx] ?? "";
      } else if (/t="(?:inlineStr|str)"/.test(attrs)) {
        text = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
          .map((t) => decodeXml(t[1])).join("")
          || decodeXml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
      } else {
        text = decodeXml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
      }
      if (text.trim()) cells.push({ letter: cell[1], text: text.trim() });
    }
    if (cells.length) rows.set(Number(rowMatch[1]), cells);
  }
  return rows;
}

export function proposeField(header: string): ExportField | null {
  const normalized = normalizeHeader(header);
  let best: { field: ExportField; score: number } | null = null;
  for (const field of EXPORT_FIELDS) {
    for (const synonym of SYNONYMS[field]) {
      const score = normalized === synonym ? synonym.length + 100
        : normalized.includes(synonym) ? synonym.length : 0;
      if (score && (!best || score > best.score)) best = { field, score };
    }
  }
  return best?.field ?? null;
}

/**
 * Detecta cabeçalho: nas primeiras 15 linhas, a com mais células de texto
 * reconhecíveis (ou, sem reconhecimento, a com mais texto). Obrigatório =
 * cabeçalho com *. Mapeamento proposto por sinônimo, campo não repete.
 */
export function detectExportTemplate(buffer: Buffer): DetectedTemplate {
  const entries = readZipEntries(buffer);
  const sheet = firstSheet(entries);
  const rows = parseRows(sheet.data.toString("utf8"), sharedStrings(entries));
  let best: { row: number; cells: ParsedCell[]; score: number } | null = null;
  for (const [row, cells] of rows) {
    if (row > 15) continue;
    const recognized = cells.filter((c) => proposeField(c.text)).length;
    const score = recognized * 10 + cells.length;
    if (!best || score > best.score) best = { row, cells, score };
  }
  if (!best || best.cells.length < 2) {
    throw new Error("modelo_invalido: cabeçalho não detectado nas primeiras linhas");
  }
  const used = new Set<ExportField>();
  const columns: TemplateColumn[] = best.cells.map((cell) => {
    let field = proposeField(cell.text);
    if (field && used.has(field)) field = null;
    if (field) used.add(field);
    return {
      letter: cell.letter,
      header: cell.text,
      required: cell.text.includes("*"),
      field,
    };
  });
  return {
    sheetName: sheet.name,
    headerRow: best.row,
    columns,
    unmappedRequired: columns.filter((c) => c.required && !c.field)
      .map((c) => c.header),
  };
}

/** Valida mapeamento confirmado: campo válido, sem repetir, obrigatório mapeado. */
export function validateMapping(
  columns: TemplateColumn[],
  mapping: Record<string, string | null>
): { columns: TemplateColumn[]; errors: string[] } {
  const errors: string[] = [];
  const used = new Set<string>();
  const merged = columns.map((column) => {
    const raw = column.letter in mapping ? mapping[column.letter] : column.field;
    const field = raw && (EXPORT_FIELDS as readonly string[]).includes(raw)
      ? (raw as ExportField) : null;
    if (raw && !field) errors.push(`Coluna ${column.letter}: campo desconhecido "${raw}".`);
    if (field && used.has(field)) {
      errors.push(`Campo ${EXPORT_FIELD_LABELS[field]} mapeado em mais de uma coluna.`);
    }
    if (field) used.add(field);
    return { ...column, field };
  });
  for (const column of merged) {
    if (column.required && !column.field) {
      errors.push(`Coluna obrigatória "${column.header}" sem campo mapeado.`);
    }
  }
  return { columns: merged, errors };
}

function fieldValue(item: ReturnDecisionItem, field: ExportField, header = ""): string | number | null {
  const money = (minor: number | null) => minor == null ? null : Math.round(minor) / 100;
  switch (field) {
    case "counterpartyName":
      // Cabeçalho oficial aceita CNPJ/CPF: chave forte vence razão social.
      return /cnpj|cpf/.test(normalizeHeader(header))
        ? spreadsheetCounterpartyKey(item)
        : item.counterpartyName;
    case "counterpartyDoc": return item.counterpartyDoc;
    case "category": return item.category;
    case "bankAccount": return exactOmieAccountName(item.bankAccount);
    case "amount": return money(item.amountMinor);
    case "issueDate": return isoToBrDate(item.issueDate);
    case "registrationDate": return isoToBrDate(item.registrationDate);
    case "dueDate": return isoToBrDate(item.dueDate);
    case "forecastDate": return isoToBrDate(item.forecastDate);
    case "settlementDate": return isoToBrDate(item.settlementDate);
    case "settlementAmount": return money(item.settlementAmountMinor);
    case "interest": return money(item.interestMinor);
    case "fine": return money(item.fineMinor);
    case "discount": return money(item.discountMinor);
    case "reconciliationDate": return isoToBrDate(item.reconciliationDate);
    case "observation": return item.observation;
    case "documentType": return item.documentType;
    case "documentNumber": return item.documentNumber;
    case "installmentNumber": return item.installmentNumber;
    case "installmentCount": return item.installmentCount;
    case "integrationCode":
      return item.integrationCode && item.integrationCode.length <= 20
        ? item.integrationCode : null;
  }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Preenche o modelo da empresa a partir da linha seguinte ao cabeçalho. */
export function fillExportTemplate(
  template: Buffer,
  detected: Pick<DetectedTemplate, "sheetName" | "headerRow" | "columns">,
  items: ReturnDecisionItem[]
): Buffer {
  const entries = readZipEntries(template);
  const sheet = entries.find((e) => e.name === detected.sheetName) ?? firstSheet(entries);
  let xml = sheet.data.toString("utf8");
  items.forEach((item, index) => {
    const rowNumber = detected.headerRow + 1 + index;
    const rowPattern = new RegExp(`<row r="${rowNumber}"[^>]*>[\\s\\S]*?</row>`);
    const existing = rowPattern.exec(xml);
    let rowXml = existing ? existing[0] : `<row r="${rowNumber}"></row>`;
    for (const column of detected.columns) {
      if (!column.field) continue;
      const value = fieldValue(item, column.field, column.header);
      if (value == null || value === "") continue;
      const ref = `${column.letter}${rowNumber}`;
      const cellPattern = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
      const match = cellPattern.exec(rowXml);
      const style = match ? (/ s="(\d+)"/.exec(match[1])?.[0] ?? "") : "";
      const cellXml = typeof value === "number"
        ? `<c r="${ref}"${style}><v>${value}</v></c>`
        : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
      rowXml = match
        ? rowXml.replace(cellPattern, cellXml)
        : rowXml.replace("</row>", `${cellXml}</row>`);
    }
    if (existing) xml = xml.replace(rowPattern, rowXml);
    else {
      const insertAt = xml.indexOf("</sheetData>");
      xml = xml.slice(0, insertAt) + rowXml + xml.slice(insertAt);
    }
  });
  sheet.data = Buffer.from(xml, "utf8");
  return writeZipEntries(entries);
}

/**
 * Trava de reimportação: mesma seleção de decisões + mesmo modelo/versão
 * gera a mesma impressão digital. Gerar de novo exige confirmação
 * explícita, porque importar o arquivo duas vezes no ERP duplica.
 */
export function exportFingerprint(
  side: ReturnSide,
  templateKey: string,
  decisionKeys: string[]
): string {
  return createHash("sha256")
    .update([side, templateKey, ...[...decisionKeys].sort()].join("\n"))
    .digest("hex");
}
