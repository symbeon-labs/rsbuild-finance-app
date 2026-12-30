import { BANK_REGISTRY, KNOWN_ORG_KEYWORDS } from "./bank-identification";
import { counterpartySignal, isEligibleForTitleMatch, isExactAmount, isPendingMovement, RECONCILIATION_RULE, withinWindow } from "./reconciliation-rule";

export type Direction = "entrada" | "saída";

export type FinancialRecord = {
  id: string;
  date: string;
  description: string;
  amount: number;
  direction: Direction;
  category: string;
  source: string;
  status: "conciliado" | "pendente" | "ignorado";
  sourceRecordId?: string;
  importBatchId?: string;
  bankCode?: string;
  bankName?: string;
  accountId?: string;
  accountLabel?: string;
  branchId?: string;
  accountType?: string;
  // Correspondência
  matchedWith?: string; // ID do registro Omie correspondente
  matchType?: "automatic" | "manual";
  matchDate?: string;
  matchAuthor?: string;
  matchJustification?: string;
  // Auditoria
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
};

export type BankMetadata = {
  bankId?: string;
  bankName?: string;
  branchId?: string;
  accountId?: string;
  accountType?: string;
  balance?: number;
  dateStart?: string;
  dateEnd?: string;
};

export type ImportResult = {
  records: FinancialRecord[];
  errors: string[];
  metadata?: BankMetadata;
};

/**
 * Decodifica extratos bancários sem presumir UTF-8.
 * Bancos brasileiros frequentemente exportam CSV/OFX em Windows-1252;
 * alguns arquivos também chegam com BOM UTF-16.
 */
export function decodeImportText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    // Arquivo já duplamente codificado (UTF-8 lido como Windows-1252 e
    // regravado) chega válido, mas como "AÃ§Ã£o". Só repara quando o padrão
    // de mojibake é inequívoco e a volta produz UTF-8 válido sem ele.
    if (/(?:Ã.|Â.){2,}/.test(text)) {
      try {
        const repaired = new TextDecoder("utf-8", { fatal: true }).decode(encodeWindows1252(text));
        if (!/(?:Ã.|Â.){2,}/.test(repaired)) return repaired;
      } catch { /* mantém o texto original */ }
    }
    return text;
  } catch {
    try {
      return new TextDecoder("windows-1252", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("Não foi possível identificar a codificação do arquivo. Exporte novamente em UTF-8 ou Windows-1252.");
    }
  }
}

/** @deprecated Use BANK_REGISTRY from bank-identification.ts directly. Kept for external consumers only. */
export const KNOWN_BANKS: Record<string, string> = {};

export function identifyBank(bankId?: string, orgName?: string): { code: string; name: string } {
  if (bankId) {
    const cleanId = bankId.trim().replace(/^0+(?=\d)/, "");
    const registered = BANK_REGISTRY[cleanId] ?? BANK_REGISTRY[bankId.trim()];
    if (registered) {
      return { code: bankId.trim(), name: registered };
    }
  }
  if (orgName) {
    const matched = KNOWN_ORG_KEYWORDS.find((k) => k.pattern.test(orgName));
    if (matched) {
      return { code: matched.code, name: matched.name };
    }
  }
  return { code: bankId?.trim() || "0000", name: orgName?.trim() || "Instituição Bancária" };
}

type Amount = { cents: number; negative: boolean };

function parseAmount(raw: string): Amount | null {
  let value = raw.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!value) return null;
  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (value.startsWith("-")) { negative = !negative; value = value.slice(1); }
  else if (value.startsWith("+")) value = value.slice(1);
  if (!/^\d[\d.,]*$/.test(value)) return null;

  let integer = "";
  let decimals = "";
  if (value.includes(",") && value.includes(".")) {
    const decimal = value.lastIndexOf(",") > value.lastIndexOf(".") ? "," : ".";
    const group = decimal === "," ? "." : ",";
    const parts = value.split(decimal);
    const grouping = new RegExp("^\\d{1,3}(" + group.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\d{3})+$");
    if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1]) || !grouping.test(parts[0])) return null;
    integer = parts[0].split(group).join("");
    decimals = parts[1];
  } else if (value.includes(",")) {
    const parts = value.split(",");
    if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1])) return null;
    [integer, decimals] = parts;
  } else if (value.includes(".")) {
    const parts = value.split(".");
    if (parts.length !== 2 || (/^\d{1,3}$/.test(parts[0]) && parts[1].length === 3) || !/^\d{1,2}$/.test(parts[1])) return null;
    [integer, decimals] = parts;
  } else integer = value;

  if (!/^\d+$/.test(integer)) return null;
  const cents = Number(integer) * 100 + Number((decimals + "00").slice(0, 2));
  return Number.isSafeInteger(cents) ? { cents, negative } : null;
}

function parseDate(raw: string): string | null {
  const value = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const br = /^(\d{2})[/.](\d{2})[/.](\d{4})$/.exec(value);
  const year = Number(iso?.[1] ?? br?.[3]);
  const month = Number(iso?.[2] ?? br?.[2]);
  const day = Number(iso?.[3] ?? br?.[1]);
  if (!iso && !br) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function detectDelimiter(input: string): string | null {
  const first = input.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((delimiter) => {
    let quoted = false;
    let count = 0;
    for (let i = 0; i < first.length; i++) {
      if (first[i] === '"') {
        if (quoted && first[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && first[i] === delimiter) count++;
    }
    return { delimiter, count };
  }).sort((a, b) => b.count - a.count);
  return counts[0].count > 0 && counts[0].count !== counts[1].count ? counts[0].delimiter : null;
}

function parseRows(input: string, delimiter: string): { rows: { line: number; cells: string[] }[]; errors: string[] } {
  const source = input.replace(/^\uFEFF/, "");
  const rows: { line: number; cells: string[] }[] = [];
  const errors: string[] = [];
  let cells: string[] = [], field = "", quoted = false, line = 1, rowLine = 1;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else { field += char; if (char === "\n") line++; }
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === delimiter) { cells.push(field.trim()); field = ""; }
    else if (char === "\n" || char === "\r") {
      cells.push(field.trim()); field = "";
      if (cells.some((v) => v !== "")) rows.push({ line: rowLine, cells });
      cells = [];
      if (char === "\r" && source[i + 1] === "\n") i++;
      line++; rowLine = line;
    } else if (char === '"') { errors.push(`Linha ${line}: aspas inesperadas.`); field += char; }
    else field += char;
  }
  if (quoted) errors.push(`Linha ${rowLine}: campo entre aspas não foi fechado.`);
  cells.push(field.trim());
  if (cells.some((v) => v !== "")) rows.push({ line: rowLine, cells });
  return { rows, errors };
}

const normalize = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const batchId = () => `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export type CsvCanonicalField = "date" | "description" | "amount" | "direction" | "category" | "cost_center" | "document" | "account";

export type CsvColumnMatch = {
  source: string;
  normalized: string;
  field: CsvCanonicalField | null;
  confidence: number;
  required: boolean;
};

const CSV_FIELD_ALIASES: Record<CsvCanonicalField, string[]> = {
  date: ["data", "date", "data movimento", "data_movimento", "data lancamento", "dt movimento", "dt lancamento", "data transacao", "transaction date", "posting date", "dt"],
  description: ["descricao", "description", "historico", "memo", "lancamento", "name", "detalhe", "identificacao", "complemento", "favorecido", "beneficiario"],
  amount: ["valor", "amount", "montante", "vlr", "vl lancamento", "vlr lancamento", "valor lancamento", "valor total", "value", "quantia"],
  direction: ["tipo", "direcao", "direction", "natureza", "tipo movimento", "operacao", "credito debito", "dc"],
  category: ["categoria", "category", "grupo", "classificacao", "tipo despesa"],
  cost_center: ["centro de custo", "cost center", "setor", "departamento", "unidade"],
  document: ["documento", "document", "numero documento", "num documento", "doc", "id transacao", "fitid"],
  account: ["conta", "account", "conta bancaria", "account id"]
};

function normalizeCsvHeader(value: string): string {
  return value.replace(/^\uFEFF/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Descoberta determinística de colunas usando o mesmo parser de cabeçalho do CSV. */
export function discoverCsvColumns(headerLine: string): CsvColumnMatch[] {
  const delimiter = detectDelimiter(headerLine);
  if (!delimiter) return [];
  const parsed = parseRows(headerLine, delimiter);
  const headers = parsed.rows[0]?.cells ?? [];
  return headers.map((source) => {
    const normalized = normalizeCsvHeader(source);
    const field = (Object.keys(CSV_FIELD_ALIASES) as CsvCanonicalField[]).find((key) =>
      CSV_FIELD_ALIASES[key].some((alias) => normalizeCsvHeader(alias) === normalized)
    ) ?? null;
    return { source, normalized, field, confidence: field ? 1 : 0, required: field === "date" || field === "description" || field === "amount" };
  });
}

export function parseCsv(text: string, filenameHint?: string): ImportResult {
  const delimiter = detectDelimiter(text);
  if (!delimiter) return { records: [], errors: ["Delimitador CSV ambíguo ou ausente; use cabeçalhos separados por vírgula, ponto e vírgula ou tabulação."] };
  const parsed = parseRows(text, delimiter);
  if (parsed.rows.length < 2) return { records: [], errors: [...parsed.errors, "O arquivo não contém linhas de dados."] };
  const headers = parsed.rows[0].cells.map(normalizeCsvHeader);
  const findField = (field: CsvCanonicalField) => headers.findIndex((header) =>
    CSV_FIELD_ALIASES[field].some((alias) => normalizeCsvHeader(alias) === header)
  );
  const dateIndex = findField("date");
  const descriptionIndex = findField("description");
  const amountIndex = findField("amount");
  const directionIndex = findField("direction");
  const categoryIndex = findField("category");
  const errors = [...parsed.errors];
  if ([dateIndex, descriptionIndex, amountIndex].some((i) => i < 0)) {
    return { records: [], errors: [...errors, "Cabeçalhos obrigatórios: Data, Descrição e Valor."] };
  }

  // Identificação do banco via nome do arquivo ou conteúdo textual das primeiras linhas
  let detectedBankInfo: { code: string; name: string } | undefined;
  if (filenameHint) {
    const matched = KNOWN_ORG_KEYWORDS.find((k) => k.pattern.test(filenameHint));
    if (matched) {
      detectedBankInfo = { code: matched.code, name: matched.name };
    }
  }
  if (!detectedBankInfo) {
    const headerSnippet = text.split(/\r?\n/).slice(0, 5).join(" ");
    const matched = KNOWN_ORG_KEYWORDS.find((k) => k.pattern.test(headerSnippet));
    if (matched) {
      detectedBankInfo = { code: matched.code, name: matched.name };
    }
  }

  const metadata: BankMetadata | undefined = detectedBankInfo
    ? {
        bankId: detectedBankInfo.code !== "0000" ? detectedBankInfo.code : undefined,
        bankName: detectedBankInfo.name
      }
    : undefined;

  const importBatchId = batchId();
  const records: FinancialRecord[] = [];
  for (const row of parsed.rows.slice(1)) {
    const date = parseDate(row.cells[dateIndex] ?? "");
    const description = (row.cells[descriptionIndex] ?? "").trim();
    const amount = parseAmount(row.cells[amountIndex] ?? "");
    const directionText = normalize(row.cells[directionIndex] ?? "");
    const declaresOut = /^(saida|debito|debit|despesa|pagamento)$/.test(directionText);
    const declaresIn = /^(entrada|credito|credit|receita|recebimento)$/.test(directionText);
    const hasUnknownDirection = directionText.length > 0 && !declaresOut && !declaresIn;
    const directionConflict = (declaresOut && declaresIn) || (amount?.negative && declaresIn);
    const direction = declaresOut || (amount?.negative && !directionText)
      ? "saída"
      : declaresIn
        ? "entrada"
        : null;

    if (!date || !description || !amount || hasUnknownDirection || directionConflict || !direction) {
      errors.push(`Linha ${row.line}: data, descrição, direção ou valor inválido/ambíguo; registro rejeitado.`);
      continue;
    }
    records.push({
      id: `csv-${importBatchId}-${row.line}`, date, description,
      amount: amount.cents / 100, direction,
      category: categoryIndex >= 0 ? (row.cells[categoryIndex] || "Não classificado") : "Não classificado",
      source: detectedBankInfo?.name ?? "Importação CSV",
      bankName: detectedBankInfo?.name,
      bankCode: detectedBankInfo && detectedBankInfo.code !== "0000" ? detectedBankInfo.code : undefined,
      status: "pendente", importBatchId
    });
  }
  return { records, errors, metadata };
}

/**
 * Parser de lançamentos do Omie ERP (exportação de movimentos/contas).
 * Reutiliza o parser CSV tolerante e converte para OmieRecord.
 */
export function parseOmieMovementsCsv(text: string): { records: OmieRecord[]; errors: string[] } {
  const parsed = parseCsv(text);
  const records: OmieRecord[] = parsed.records.map((record) => ({
    id: `omie-erp-${record.id}`,
    date: record.date,
    description: record.description,
    amount: record.amount,
    direction: record.direction,
    category: record.category === "Não classificado" ? undefined : record.category
  }));
  return { records, errors: parsed.errors };
}

function parseOfxDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  const normalized =
    cleaned.includes(",") && !cleaned.includes(".")
      ? cleaned.replace(",", ".")
      : cleaned.includes(",") && cleaned.includes(".")
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned;
  if (!/^[-+]?\d+(?:\.\d{1,4})?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseOfx(text: string, filenameHint?: string): ImportResult {
  if (!/<OFX[>\s]/i.test(text)) return { records: [], errors: ["O arquivo não possui uma estrutura OFX reconhecida."] };

  // Fix encoding header for Brazilian banks (Inter, Itaú, etc.)
  // They declare ENCODING:1252 which is invalid; fix to USASCII before parsing
  let fixedText = text.replace(/ENCODING:\s*1252/gi, "ENCODING:USASCII");

  const get = (block: string, tag: string) => block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, "i"))?.[1]?.trim() ?? "";

  // Extract bank account metadata from header / statement
  const rawBankId = get(fixedText, "BANKID");
  const branchId = get(fixedText, "BRANCHID") || undefined;
  const accountId = get(fixedText, "ACCTID") || undefined;
  const accountType = get(fixedText, "ACCTTYPE") || undefined;
  const org = get(fixedText, "ORG") || get(fixedText, "FID") || undefined;
  const rawBalance = get(fixedText, "BALAMT");
  const parsedBalance = rawBalance ? parseOfxDecimal(rawBalance) : null;
  const balanceNum = parsedBalance !== null ? parsedBalance : undefined;
  const dtStart = get(fixedText, "DTSTART") || undefined;
  const dtEnd = get(fixedText, "DTEND") || undefined;

  let bankInfo = identifyBank(rawBankId, org);
  // Fallback por nome do arquivo quando BANKID e ORG não vierem preenchidos no OFX
  if (bankInfo.name === "Instituição Bancária" && filenameHint) {
    const fileMatch = KNOWN_ORG_KEYWORDS.find((k) => k.pattern.test(filenameHint));
    if (fileMatch) {
      bankInfo = {
        code: rawBankId || (fileMatch.code !== "0000" ? fileMatch.code : "0000"),
        name: fileMatch.name
      };
    }
  }
  const metadata: BankMetadata = {
    bankId: bankInfo.code !== "0000" ? bankInfo.code : (rawBankId || undefined),
    bankName: bankInfo.name,
    branchId,
    accountId,
    accountType,
    balance: Number.isFinite(balanceNum) ? balanceNum : undefined,
    dateStart: dtStart ? dtStart.slice(0, 8) : undefined,
    dateEnd: dtEnd ? dtEnd.slice(0, 8) : undefined,
  };

  const blockMatches = [...fixedText.matchAll(/<STMTTRN\b[^>]*>([\s\S]*?)(?=<\/STMTTRN\s*>|<STMTTRN\b|<\/BANKTRANLIST\s*>)/gi)];
  const blocks = blockMatches.map(m => ({ block: m[1] ?? "", index: blockMatches.indexOf(m) }));
  const records: FinancialRecord[] = [];
  const errors: string[] = [];
  const importBatchId = batchId();

  const sourceLabel = bankInfo.name !== "Instituição Bancária"
    ? (accountId ? bankInfo.name + " - C/C " + accountId : bankInfo.name)
    : (accountId ? "Conta " + accountId : "Importação OFX");

  // Cada STMTTRN permanece independente. FITID é preservado como origem,
  // mas não autoriza fundir transações por prefixo ou coincidência de ID.
  blocks.forEach(({ block, index }) => {
    const fitid = get(block, "FITID");
    const posted = get(block, "DTPOSTED").slice(0, 8);
    const date = /^\d{8}$/.test(posted)
      ? parseDate(posted.slice(0, 4) + "-" + posted.slice(4, 6) + "-" + posted.slice(6, 8))
      : null;
    const rawAmount = get(block, "TRNAMT");
    const parsedSignedAmount = parseOfxDecimal(rawAmount);
    const amountIsValid = parsedSignedAmount !== null;
    const signedAmount = amountIsValid ? parsedSignedAmount : NaN;
    const trnType = get(block, "TRNTYPE").toUpperCase();
    if (!date || !amountIsValid || !Number.isSafeInteger(Math.round(Math.abs(signedAmount) * 100))) {
      errors.push("Movimento OFX " + (index + 1) + " (FITID: " + (fitid || "sem ID") + "): data ou valor inválido.");
      return;
    }
    if (trnType === "CREDIT" && signedAmount < 0) {
      errors.push("Movimento OFX " + (index + 1) + " (FITID: " + (fitid || "sem ID") + "): TRNTYPE CREDIT conflita com valor negativo.");
      return;
    }
    const description = get(block, "NAME") || get(block, "MEMO") || "Movimento bancário";
    // OFX de alguns bancos representa saldo/posição como STMTTRN: abertura
    // (SALDO ANTERIOR) e posição do dia (SALDO TOTAL DISPONÍVEL DIA, provado
    // no Itaú parcial retido — 5 linhas virariam entradas falsas). Posição
    // não é fluxo financeiro e nunca deve virar lançamento.
    const positionLabel = /^(SALDO (ANTERIOR|INICIAL|DE ABERTURA|TOTAL DISPONIVEL( DIA)?|DISPONIVEL( DO DIA| DIA)?|DO DIA|FINAL|ATUAL))(?:\b|\s|$)/;
    const isPosition = [get(block, "NAME"), get(block, "MEMO")].some((field) =>
      positionLabel.test(field.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleUpperCase("pt-BR")));
    if (isPosition) return;
    const direction: Direction = trnType === "DEBIT" ? "saída" : trnType === "CREDIT" ? "entrada" : signedAmount < 0 ? "saída" : "entrada";
    records.push({
      id: "ofx-" + importBatchId + "-" + (index + 1),
      date,
      description,
      amount: Math.abs(Math.round(signedAmount * 100) / 100),
      direction,
      category: "Não classificado",
      source: sourceLabel,
      status: "pendente",
      sourceRecordId: fitid || undefined,
      bankCode: bankInfo.code !== "0000" ? bankInfo.code : (rawBankId || undefined),
      bankName: bankInfo.name,
      accountId,
      branchId,
      accountType,
      importBatchId
    });
  });
  // Validate date ordering (should be chronological)
  for (let i = 1; i < records.length; i++) {
    if (records[i].date < records[i - 1].date) {
      errors.push("Os movimentos não estão em ordem cronológica crescente. Alguns sistemas exigem ordenação por data.");
      break;
    }
  }

  if (!blocks.length) errors.push("O extrato OFX não contém movimentos reconhecíveis.");
  return { records, errors, metadata };
}

export function generateOmieOfx(records: FinancialRecord[], metadata?: BankMetadata): string {
  if (!records.length) throw new Error("Não há movimentações para exportar.");
  const bankIds = [...new Set(records.map((record) => record.bankCode).filter(Boolean))];
  const accountIds = [...new Set(records.map((record) => record.accountId).filter(Boolean))];
  if (bankIds.length > 1 || accountIds.length > 1) {
    throw new Error("Exportação bloqueada: o arquivo deve conter registros de uma única conta bancária.");
  }
  const bankId = metadata?.bankId || (bankIds.length === 1 ? bankIds[0] : undefined);
  const acctId = metadata?.accountId || (accountIds.length === 1 ? accountIds[0] : undefined);
  if (!bankId || !acctId || bankIds.length !== 1 || accountIds.length !== 1) {
    throw new Error("Exportação bloqueada: instituição e conta bancária devem estar identificadas em todos os registros.");
  }
  if (records.some((record) => record.bankCode !== bankId || record.accountId !== acctId)) {
    throw new Error("Exportação bloqueada: os metadados bancários dos registros não são consistentes.");
  }
  const accountType = metadata?.accountType || records[0]?.accountType;
  if (!accountType || !["CHECKING", "SAVINGS", "MONEYMRKT", "CREDITLINE"].includes(accountType.toUpperCase())) {
    throw new Error("Exportação bloqueada: tipo de conta OFX não identificado ou inválido.");
  }
  if (records.some((record) => record.accountType && record.accountType !== accountType)) {
    throw new Error("Exportação bloqueada: os registros possuem tipos de conta diferentes.");
  }
  const now = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

  // Ordenar cronologicamente para conformidade estrita com o leitor do Omie
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));

  const transactions = sorted.map((r, i) => {
    const trnType = r.direction === "entrada" ? "CREDIT" : "DEBIT";
    const sign = r.direction === "saída" ? "-" : "";
    const amtStr = `${sign}${r.amount.toFixed(2)}`;
    const dtPosted = r.date.replace(/-/g, "") + "120000[-03:EST]";
    const fitid = r.sourceRecordId || `OMIE-${r.id || i + 1}`;
    // Higienizar texto para evitar quebras no leitor XML/SGML do Omie
    const memo = r.description.replace(/[<>&]/g, " ").trim();

    return `          <STMTTRN>
            <TRNTYPE>${trnType}</TRNTYPE>
            <DTPOSTED>${dtPosted}</DTPOSTED>
            <TRNAMT>${amtStr}</TRNAMT>
            <FITID>${fitid}</FITID>
            <MEMO>${memo}</MEMO>
          </STMTTRN>`;
  }).join("\n");

  const dtStart = sorted[0]?.date.replace(/-/g, "") || now.slice(0, 8);
  const dtEnd = sorted[sorted.length - 1]?.date.replace(/-/g, "") || now.slice(0, 8);

  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:1252
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
  <SIGNONMSGSRSV1>
    <SONRS>
      <STATUS>
        <CODE>0</CODE>
        <SEVERITY>INFO</SEVERITY>
      </STATUS>
      <DTSERVER>${now}</DTSERVER>
      <LANGUAGE>POR</LANGUAGE>
    </SONRS>
  </SIGNONMSGSRSV1>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <TRNUID>1</TRNUID>
      <STATUS>
        <CODE>0</CODE>
        <SEVERITY>INFO</SEVERITY>
      </STATUS>
      <STMTRS>
        <CURDEF>BRL</CURDEF>
        <BANKACCTFROM>
          <BANKID>${bankId}</BANKID>
          <ACCTID>${acctId}</ACCTID>
          <ACCTTYPE>${accountType.toUpperCase()}</ACCTTYPE>
        </BANKACCTFROM>
        <BANKTRANLIST>
          <DTSTART>${dtStart}120000</DTSTART>
          <DTEND>${dtEnd}120000</DTEND>
${transactions}
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;
}

/** Codifica bytes Windows-1252 compatíveis com o cabeçalho do arquivo OFX. */
export function encodeWindows1252(value: string): Uint8Array {
  const special: Record<string, number> = {
    "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86,
    "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c,
    "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95,
    "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
    "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f
  };
  const bytes: number[] = [];
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    if (codePoint <= 0x7f || (codePoint >= 0xa0 && codePoint <= 0xff)) bytes.push(codePoint);
    else if (special[character] !== undefined) bytes.push(special[character]);
    else throw new Error("O caractere \"" + character + "\" não pode ser representado em Windows-1252.");
  }
  return new Uint8Array(bytes);
}

export function filterRecordsByPeriod<T extends { date: string }>(records: T[], days: number, now: Date = new Date()): T[] {
  if (!Number.isInteger(days) || days < 1) throw new Error("O período deve ser um número inteiro positivo de dias.");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(today);
  start.setDate(start.getDate() - days + 1);
  const from = start.getFullYear().toString().padStart(4, "0") + "-" + (start.getMonth() + 1).toString().padStart(2, "0") + "-" + start.getDate().toString().padStart(2, "0");
  const to = today.getFullYear().toString().padStart(4, "0") + "-" + (today.getMonth() + 1).toString().padStart(2, "0") + "-" + today.getDate().toString().padStart(2, "0");
  return records.filter((record) => record.date >= from && record.date <= to);
}

export type PeriodOption =
  | "all"
  | "current_month"
  | "last_month"
  | "30"
  | "90"
  | "365"
  | "year"
  | "custom";

export interface PeriodFilterState {
  option: PeriodOption;
  startDate?: string;
  endDate?: string;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear().toString().padStart(4, "0");
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type OmieEvidenceType = "movement" | "payable_title" | "receivable_title";

export type OmieRecord = {
  id: string;
  date: string;
  description: string;
  amount: number;
  direction: Direction;
  documentNumber?: string;
  category?: string;
  evidenceId?: string;
  evidenceType?: OmieEvidenceType;
  status?: string;
  balance?: number;
  sourceSystem?: string;
};

export type MatchResult = {
  bankRecord: FinancialRecord;
  omieRecord?: OmieRecord;
  matchType: "automatic" | "manual" | "none";
  matchScore?: number;
  matchReason?: string;
};

/**
 * Motor de correspondência v1 (sandbox/validação): mesma régua da
 * fachada (lote 4) — entrada pendente elegível, valor exato, janela de
 * 14 dias e sinal de contraparte/documento da fachada. Sem sinal de
 * identidade, valor+data não casa automaticamente.
 */
export function matchRecords(
  bankRecords: FinancialRecord[],
  omieRecords: OmieRecord[],
  author: string = "sistema"
): {
  matched: MatchResult[];
  unmatchedBank: FinancialRecord[];
  unmatchedOmie: OmieRecord[];
} {
  const matched: MatchResult[] = [];
  const unmatchedBank: FinancialRecord[] = [];
  const unmatchedOmie: OmieRecord[] = [...omieRecords];
  const now = new Date().toISOString();

  for (const bankRecord of bankRecords) {
    // Entrada única: pendente + elegível (agregado na trilha própria).
    if (!isPendingMovement(bankRecord) || !isEligibleForTitleMatch(bankRecord.description)) { unmatchedBank.push(bankRecord); continue; }
    let bestMatch: OmieRecord | undefined;
    let bestScore = 0;
    let bestReason = "";

    for (let i = 0; i < unmatchedOmie.length; i++) {
      const omieRecord = unmatchedOmie[i];
      let score = 0;
      let reason = "";

      // Direção deve ser igual
      if (bankRecord.direction !== omieRecord.direction) continue;

      // Valor deve ser exatamente igual
      if (!isExactAmount(bankRecord.amount, omieRecord.amount)) continue;

      score += 50;
      reason += "valor exato; ";

      // Janela única da fachada (14 dias), não tolerância própria.
      if (!withinWindow(bankRecord.date, omieRecord.date, RECONCILIATION_RULE.windowDays)) continue;
      if (bankRecord.date === omieRecord.date) {
        score += 30;
        reason += "data exata; ";
      } else {
        score += 20;
        reason += `data dentro da janela de ${RECONCILIATION_RULE.windowDays} dias; `;
      }

      // Documento coincidente
      if (bankRecord.sourceRecordId && omieRecord.documentNumber) {
        if (bankRecord.sourceRecordId === omieRecord.documentNumber) {
          score += 20;
          reason += "documento coincide; ";
        }
      }

      // Descrição contém documento
      if (omieRecord.documentNumber && bankRecord.description.includes(omieRecord.documentNumber)) {
        score += 15;
        reason += "descrição contém documento; ";
      }

      // Sinal de contraparte único da fachada sobre a descrição ERP.
      const signal = counterpartySignal(bankRecord.description, {
        documentNumber: omieRecord.documentNumber,
        names: [omieRecord.description],
      });
      if (signal === "contraparte") {
        score += 10;
        reason += "contraparte compatível; ";
      }

      // Automático só com identidade (documento/contraparte), nunca
      // valor+data sozinhos.
      const hasIdentity = signal !== null ||
        (bankRecord.sourceRecordId && omieRecord.documentNumber &&
          bankRecord.sourceRecordId === omieRecord.documentNumber);
      if (hasIdentity && score >= 80 && score > bestScore) {
        bestMatch = omieRecord;
        bestScore = score;
        bestReason = reason;
      }
    }

    if (bestMatch) {
      matched.push({
        bankRecord: {
          ...bankRecord,
          matchedWith: bestMatch.id,
          matchType: "automatic",
          matchDate: now,
          matchAuthor: author,
          matchJustification: bestReason,
          status: "conciliado"
        },
        omieRecord: bestMatch,
        matchType: "automatic",
        matchScore: bestScore,
        matchReason: bestReason
      });

      // Remover da lista de não casados
      const idx = unmatchedOmie.indexOf(bestMatch);
      if (idx > -1) unmatchedOmie.splice(idx, 1);
    } else {
      unmatchedBank.push(bankRecord);
    }
  }

  return { matched, unmatchedBank, unmatchedOmie };
}

/**
 * Realiza correspondência manual entre registro bancário e registro Omie
 * Trilha de auditoria: registra autor e horário da ação
 */
export function manualMatch(
  bankRecord: FinancialRecord,
  omieRecord: OmieRecord,
  justification: string,
  author: string
): FinancialRecord {
  if (!justification.trim()) throw new Error("A justificativa é obrigatória para correspondência manual.");
  const now = new Date().toISOString();
  return {
    ...bankRecord,
    matchedWith: omieRecord.id,
    matchType: "manual",
    matchDate: now,
    matchAuthor: author,
    matchJustification: justification,
    status: "conciliado",
    updatedAt: now,
    updatedBy: author
  };
}

/**
 * Remove correspondência manual
 * Trilha de auditoria: registra autor e horário da ação
 */
export function unmatchRecord(bankRecord: FinancialRecord, author: string): FinancialRecord {
  const now = new Date().toISOString();
  return {
    ...bankRecord,
    matchedWith: undefined,
    matchType: undefined,
    matchDate: undefined,
    matchAuthor: undefined,
    matchJustification: undefined,
    status: "pendente",
    updatedAt: now,
    updatedBy: author
  };
}

/**
 * Adiciona trilha de auditoria ao criar novo registro
 */
export function addAuditTrail(record: FinancialRecord, author: string): FinancialRecord {
  const now = new Date().toISOString();
  return {
    ...record,
    createdAt: now,
    createdBy: author,
    updatedAt: now,
    updatedBy: author
  };
}

/**
 * Atualiza trilha de auditoria ao modificar registro
 */
export function updateAuditTrail(record: FinancialRecord, author: string): FinancialRecord {
  return {
    ...record,
    updatedAt: new Date().toISOString(),
    updatedBy: author
  };
}

export function filterRecordsByPeriodOption<T extends { date: string }>(
  records: T[],
  filter: PeriodFilterState,
  referenceDate: Date = new Date()
): T[] {
  if (!filter || filter.option === "all") return records;

  const now = referenceDate;
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  if (filter.option === "current_month") {
    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    const from = toIsoDate(firstDay);
    const to = toIsoDate(lastDay);
    return records.filter((r) => r.date >= from && r.date <= to);
  }

  if (filter.option === "last_month") {
    const firstDay = new Date(currentYear, currentMonth - 1, 1);
    const lastDay = new Date(currentYear, currentMonth, 0);
    const from = toIsoDate(firstDay);
    const to = toIsoDate(lastDay);
    return records.filter((r) => r.date >= from && r.date <= to);
  }

  if (filter.option === "year") {
    const firstDay = new Date(currentYear, 0, 1);
    const lastDay = new Date(currentYear, 11, 31);
    const from = toIsoDate(firstDay);
    const to = toIsoDate(lastDay);
    return records.filter((r) => r.date >= from && r.date <= to);
  }

  if (filter.option === "30" || filter.option === "90" || filter.option === "365") {
    return filterRecordsByPeriod(records, parseInt(filter.option, 10), referenceDate);
  }

  if (filter.option === "custom") {
    const from = filter.startDate?.trim() || "";
    const to = filter.endDate?.trim() || "";
    return records.filter((r) => {
      if (from && r.date < from) return false;
      if (to && r.date > to) return false;
      return true;
    });
  }

  return records;
}
export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatDate(value: string): string {
  const [year, month, day] = String(value ?? "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : "—";
}
