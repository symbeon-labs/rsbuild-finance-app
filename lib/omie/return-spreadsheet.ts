/**
 * Planilhas oficiais Omie de devolução (contrato de extração §6).
 *
 * Gera Contas a Pagar / Contas a Receber preenchidas a partir das decisões
 * registradas na conciliação, preservando o template oficial (abas,
 * instruções, cabeçalho com obrigatórios *, Config, estilos e validações)
 * por edição direta do OOXML — bibliotecas de planilha genéricas apagam
 * estilos/validações do template.
 *
 * Regras duras:
 * - obrigatório faltando = exceção nomeada, linha não é gerada, nada é
 *   inventado (Data de Registro nunca vira emissão);
 * - conferência de título já liquidado no Omie não vira linha de baixa;
 * - re-gerar o mesmo lote não duplica (chave = decisão);
 * - gerar o arquivo não é escrita no Omie.
 */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { isRawOmieCode } from "./title-sync";

export type ReturnSide = "payable" | "receivable";

export type ReturnDecisionItem = {
  /** Chave de idempotência: id da decisão/baixa registrada. */
  decisionKey: string;
  side: ReturnSide;
  /** "baixa" = decisão que baixa de verdade; "conferencia" = exato já
   * liquidado no Omie, fora da planilha por definição. */
  kind: "baixa" | "conferencia" | "pendente_baixa";
  counterpartyName: string | null;
  counterpartyDoc: string | null;
  category: string | null;
  bankAccount: string | null;
  amountMinor: number;
  issueDate: string | null;
  registrationDate: string | null;
  dueDate: string | null;
  forecastDate: string | null;
  settlementDate: string | null;
  settlementAmountMinor: number | null;
  interestMinor: number | null;
  fineMinor: number | null;
  discountMinor: number | null;
  reconciliationDate: string | null;
  observation: string | null;
  documentType: string | null;
  documentNumber: string | null;
  installmentNumber: number | null;
  installmentCount: number | null;
  /** Código de integração real do título (codigo_lancamento_integracao),
   *  nunca o codigo_lancamento_omie interno. Null honesto quando ausente. */
  integrationCode: string | null;
  /** false = baixa sem título Omie encontrado no registro local. */
  titleLinked?: boolean;
  /** Origem do título no registro local; retorno só de omie_api. */
  titleSourceSystem?: string | null;
  /** Status local do título (paid/baixado/open/pendente/parcial/...). */
  titleStatus?: string | null;
  /** Status do título NO OMIE na última sincronização (notes "Omie: X"),
   *  normalizado: aberto | parcial | liquidado | cancelado | desconhecido.
   *  A baixa local muda o status local, não o do Omie — é este que decide
   *  se a linha de retorno duplicaria uma baixa já feita na Omie. */
  titleOmieStatus?: OmieTitleStatus;
  /** Baixa já exportada em geração anterior (marca por decisão). */
  alreadyExported?: boolean;
  /** Motivo específico da exceção (ex.: título do conjunto ausente no
   *  registro local); sem ele vale o motivo padrão do kind. */
  exceptionReason?: string;
};

export type OmieTitleStatus =
  | "aberto" | "parcial" | "liquidado" | "cancelado" | "desconhecido";

export type ReturnDecisionRecord = {
  id?: unknown;
  financial_record_id?: unknown;
  decision_type?: unknown;
  decision_sequence?: unknown;
  created_at?: unknown;
  payable_title_id?: unknown;
  receivable_title_id?: unknown;
  /** Conjunto de títulos da conferência (ex.: DDA N:1); null = evidência
   *  única em payable_title_id/receivable_title_id. */
  evidence_title_ids?: unknown;
};

/**
 * Títulos de uma decisão de conferência, expandidos: conjunto DDA conta
 * título a título (evidence_title_ids), nunca 1 pelo movimento inteiro.
 * O título primário (payable/receivable_title_id) entra sempre, mesmo se
 * o conjunto gravado não o repetir; duplicados e valores não-texto saem.
 * Sem conjunto, devolve só o primário (ou vazio se não houver evidência).
 */
export function decisionEvidenceTitleIds(
  decision: ReturnDecisionRecord
): string[] {
  const primary = typeof decision.payable_title_id === "string" && decision.payable_title_id
    ? decision.payable_title_id
    : typeof decision.receivable_title_id === "string" && decision.receivable_title_id
      ? decision.receivable_title_id
      : null;
  const fromSet = Array.isArray(decision.evidence_title_ids)
    ? decision.evidence_title_ids.filter(
        (value): value is string => typeof value === "string" && value.length > 0)
    : [];
  return [...new Set([primary, ...fromSet].filter(
    (value): value is string => value !== null))];
}

function decisionSequence(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return BigInt(Math.trunc(value));
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  return BigInt(-1);
}

/**
 * Decisões vigentes para a prévia do retorno: a ÚLTIMA decisão de cada
 * movimento manda. Match desfeito por `unmatch` posterior sai da conta e
 * rematch substitui o match anterior — contar todo o histórico inflava
 * as conferências (800 históricas para 417 vigentes no operacional).
 * Ordena por decision_sequence (desempate created_at/id) em vez de
 * confiar na ordem que a consulta devolveu.
 */
export function activeReturnDecisions<T extends ReturnDecisionRecord>(
  decisions: readonly T[]
): T[] {
  const sorted = [...decisions].sort((a, b) => {
    const sequenceA = decisionSequence(a.decision_sequence);
    const sequenceB = decisionSequence(b.decision_sequence);
    if (sequenceA !== sequenceB) return sequenceA > sequenceB ? -1 : 1;
    const createdA = typeof a.created_at === "string" ? a.created_at : "";
    const createdB = typeof b.created_at === "string" ? b.created_at : "";
    if (createdA !== createdB) return createdA > createdB ? -1 : 1;
    const idA = typeof a.id === "string" ? a.id : "";
    const idB = typeof b.id === "string" ? b.id : "";
    return idA > idB ? -1 : idA < idB ? 1 : 0;
  });
  const latestByMovement = new Map<string, T>();
  for (const decision of sorted) {
    const movementId = typeof decision.financial_record_id === "string"
      ? decision.financial_record_id : null;
    if (!movementId || latestByMovement.has(movementId)) continue;
    latestByMovement.set(movementId, decision);
  }
  return [...latestByMovement.values()].filter(
    (decision) =>
      decision.decision_type === "manual_match" ||
      decision.decision_type === "erp_match");
}

/** Status Omie gravado pela sincronização em notes ("Omie: A VENCER · ..."). */
export function omieTitleStatusFromNotes(notes: string | null | undefined): OmieTitleStatus {
  const head = (notes ?? "").split("·")[0].trim().toUpperCase();
  if (head.startsWith("FECHADO NA SINCRONIZA")) return "liquidado";
  if (!head.startsWith("OMIE:")) return "desconhecido";
  const status = head.slice("OMIE:".length).trim();
  if (status.includes("PARCIAL")) return "parcial";
  if (status.includes("CANCEL")) return "cancelado";
  if (["PAGO", "RECEBIDO", "LIQUIDADO", "BAIXADO"].some(
    (settled) => status === settled || status.startsWith(`${settled} `))) return "liquidado";
  if (["A VENCER", "ATRASADO", "VENCE HOJE", "EM ABERTO", "ABERTO"].includes(status)) return "aberto";
  return "desconhecido";
}

/**
 * Motivo pelo qual uma baixa registrada NÃO pode virar linha de retorno,
 * ou null quando elegível: só baixa executada em título aberto/parcial
 * NO OMIE, origem omie_api. Conferência nunca entra aqui (kind próprio).
 */
export function returnIneligibilityReason(item: ReturnDecisionItem): string | null {
  if (item.titleLinked === false) {
    return "Baixa sem título Omie vinculado no registro local — sincronize os títulos/histórico e confira o vínculo da baixa antes de gerar.";
  }
  if (item.titleSourceSystem !== undefined && item.titleSourceSystem !== "omie_api") {
    return "Título fora da origem Omie (manual/importado) — retorno Omie só nasce de baixa em título omie_api; confira a origem antes de gerar.";
  }
  if (item.titleOmieStatus === "liquidado") {
    return "Título já liquidado no Omie — gerar a linha duplicaria a baixa na importação. Se a baixa foi desta conciliação e já importada, nada a gerar; se não, confira na Omie.";
  }
  if (item.titleOmieStatus === "cancelado") {
    return "Título cancelado no Omie — baixa não pode voltar como linha de retorno; confira o cancelamento na Omie.";
  }
  if (item.titleOmieStatus === "desconhecido") {
    return "Status do título no Omie desconhecido no registro local — ressincronize os títulos antes de gerar, para não duplicar baixa.";
  }
  return null;
}

export type ReturnException = {
  decisionKey: string;
  side: ReturnSide;
  documentNumber: string | null;
  counterpartyName: string | null;
  missing: string[];
  /** Motivo acionável: vínculo ausente ou campo faltando no título. */
  reason: string;
};

export type ReturnWarning = {
  decisionKey: string;
  side: ReturnSide;
  documentNumber: string | null;
  counterpartyName: string | null;
  /** Valor da Conta − (baixa + desconto − juros − multa), em centavos. */
  unexplainedMinor: number;
  reason: string;
};

export const RETURN_IMPORT_DUPLICATE_WARNING =
  "Atenção: a importação por planilha do Omie é cadastro/inclusão em lote e pode criar um título novo já baixado em vez de baixar o título existente. Confira na prévia do Omie se o documento já existe antes de confirmar; se duplicar, não confirme a importação.";

/**
 * O sync monta o rótulo interno da conta como "descricao · codigo_banco"
 * para a régua de conciliação reconhecer o banco. Na planilha, Conta
 * Corrente precisa ser o nome exato cadastrado no Omie (descricao), sem
 * o sufixo interno de 3 dígitos.
 */
export function exactOmieAccountName(value: string | null): string | null {
  if (!value) return null;
  const exact = value.trim().replace(/\s*·\s*\d{3}$/, "").trim();
  return exact || null;
}

function validCounterpartyDoc(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length === 11 || digits.length === 14 ? value.trim() : null;
}

/** Cliente/Fornecedor: CPF/CNPJ é chave mais forte que razão social. */
export function spreadsheetCounterpartyKey(item: ReturnDecisionItem): string | null {
  return validCounterpartyDoc(item.counterpartyDoc) ?? item.counterpartyName;
}

export type ReturnObservationTrail = {
  existing?: string | null;
  movementDescription?: string | null;
  movementDate?: string | null;
  movementAccount?: string | null;
  counterpartyName?: string | null;
  counterpartyDoc?: string | null;
  justification?: string | null;
  actorLabel?: string | null;
  confirmedAt?: string | null;
  decisionKey?: string | null;
};

/** Observações com trilha da conciliação para o operador conferir no Omie. */
export function buildReturnObservation(trail: ReturnObservationTrail): string | null {
  const parts: string[] = [];
  const add = (value: string | null | undefined) => {
    const clean = value?.trim().replace(/\s+/g, " ");
    if (clean && !parts.includes(clean)) parts.push(clean);
  };
  add(trail.existing);
  const movement = [
    trail.movementDescription?.trim(),
    trail.movementDate ? `em ${isoToBrDate(trail.movementDate) ?? trail.movementDate}` : null,
    trail.movementAccount ? `conta do movimento: ${trail.movementAccount}` : null,
  ].filter(Boolean).join(" ");
  if (movement) add(`Conciliação RSBUILD: ${movement}`);
  const counterparty = [trail.counterpartyName, validCounterpartyDoc(trail.counterpartyDoc)]
    .filter(Boolean).join(" · ");
  if (counterparty) add(`Contraparte conferida: ${counterparty}`);
  add(trail.justification ? `Justificativa: ${trail.justification}` : null);
  const confirmed = [
    trail.actorLabel ? `confirmada por ${trail.actorLabel}` : null,
    trail.confirmedAt ? `em ${isoToBrDate(trail.confirmedAt) ?? trail.confirmedAt.slice(0, 10)}` : null,
  ].filter(Boolean).join(" ");
  if (confirmed) add(`Baixa ${confirmed}`);
  if (trail.decisionKey) add(`Decisão ${trail.decisionKey}`);
  const observation = parts.join(" | ").slice(0, 1000).trim();
  return observation || null;
}

export type ReturnPreview = {
  sides: Record<ReturnSide, {
    rows: number;
    totalAmountMinor: number;
    totalSettlementMinor: number;
    exceptions: ReturnException[];
    warnings: ReturnWarning[];
    excludedConferences: number;
    /** Baixas já exportadas em geração anterior, fora desta planilha. */
    excludedAlreadyExported: number;
  }>;
  duplicatesRemoved: number;
  importWarning: string;
};

/**
 * Divergência sem explicação entre Valor da Conta e valor baixado:
 * baixa deveria fechar com conta + juros + multa − desconto. Tarifa de
 * administradora não entra aqui — ela é débito separado no extrato, nunca
 * desconto inventado na linha.
 */
export function unexplainedDivergenceMinor(item: ReturnDecisionItem): number {
  if (item.settlementAmountMinor == null) return 0;
  return item.amountMinor
    + (item.interestMinor ?? 0)
    + (item.fineMinor ?? 0)
    - (item.discountMinor ?? 0)
    - item.settlementAmountMinor;
}

const REQUIRED_LABELS: Record<ReturnSide, Record<string, string>> = {
  payable: {
    counterparty: "Fornecedor *",
    category: "Categoria *",
    bankAccount: "Conta Corrente *",
    amount: "Valor da Conta *",
    registrationDate: "Data de Registro *",
    dueDate: "Data de Vencimento *",
    settlementDate: "Data do Pagamento",
    settlementAmount: "Valor do Pagamento",
    integrationCode: "Código de Integração (máx. 20 caracteres)",
  },
  receivable: {
    counterparty: "Cliente *",
    category: "Categoria *",
    bankAccount: "Conta Corrente *",
    amount: "Valor da Conta *",
    registrationDate: "Data de Registro *",
    dueDate: "Data de Vencimento *",
    settlementDate: "Data do Recebimento",
    settlementAmount: "Valor do Recebimento",
    integrationCode: "Código de Integração (máx. 20 caracteres)",
  },
};

function isPlaceholderName(name: string | null): boolean {
  return !name || name === "Omie" || /^Omie \d+$/.test(name.trim());
}

export function missingRequired(item: ReturnDecisionItem): string[] {
  const labels = REQUIRED_LABELS[item.side];
  const missing: string[] = [];
  if (isPlaceholderName(item.counterpartyName)) missing.push(labels.counterparty);
  if (!item.category || isRawOmieCode(item.category)) missing.push(labels.category);
  if (!item.bankAccount || isRawOmieCode(item.bankAccount)) missing.push(labels.bankAccount);
  if (!Number.isFinite(item.amountMinor) || item.amountMinor <= 0) missing.push(labels.amount);
  if (!item.registrationDate) missing.push(labels.registrationDate);
  if (!item.dueDate) missing.push(labels.dueDate);
  if (item.kind === "baixa") {
    // Baixa sem data/valor não é linha de retorno: gerar com a célula
    // vazia importaria título aberto novo no ERP, sem baixar nada.
    // Exceção nomeada, nunca célula silenciosa nem warning.
    if (!isoToBrDate(item.settlementDate)) missing.push(labels.settlementDate);
    if (item.settlementAmountMinor == null
        || !Number.isFinite(item.settlementAmountMinor)
        || item.settlementAmountMinor <= 0) {
      missing.push(labels.settlementAmount);
    }
    // Código acima de 20 não é truncado nem omitido em silêncio: omitir
    // apagaria a chave externa do título sem o operador saber.
    if (item.integrationCode && item.integrationCode.length > 20) {
      missing.push(labels.integrationCode);
    }
  }
  return missing;
}

export type ClassifiedReturn = {
  valid: ReturnDecisionItem[];
  exceptions: ReturnException[];
  excludedConferences: ReturnDecisionItem[];
  excludedAlreadyExported: ReturnDecisionItem[];
  duplicatesRemoved: number;
};

export type ClassifyReturnOptions = {
  includeAlreadyExported?: boolean;
  /** Regeração escopada: só estas decisionKeys já exportadas reentram;
   *  qualquer outra já exportada continua fora. */
  includeAlreadyExportedKeys?: ReadonlySet<string> | readonly string[];
};

export function classifyReturnItems(
  items: ReturnDecisionItem[],
  options: ClassifyReturnOptions = {}
): ClassifiedReturn {
  const scopedExportedKeys = options.includeAlreadyExportedKeys
    ? new Set(options.includeAlreadyExportedKeys)
    : null;
  const seen = new Set<string>();
  const valid: ReturnDecisionItem[] = [];
  const exceptions: ReturnException[] = [];
  const excludedConferences: ReturnDecisionItem[] = [];
  const excludedAlreadyExported: ReturnDecisionItem[] = [];
  let duplicatesRemoved = 0;
  for (const item of items) {
    if (seen.has(item.decisionKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(item.decisionKey);
    if (item.kind === "conferencia") {
      excludedConferences.push(item);
      continue;
    }
    if (item.kind === "pendente_baixa") {
      // Decisão sem baixa em título aberto/parcial não é conferência:
      // é baixa pendente de execução. Nunca vira linha nem some como
      // conferência — exceção nomeada com a próxima ação.
      exceptions.push({
        decisionKey: item.decisionKey,
        side: item.side,
        documentNumber: item.documentNumber,
        counterpartyName: item.counterpartyName,
        missing: [],
        reason: item.exceptionReason
          ?? "Decisão registrada sem baixa executada e título ainda aberto/parcial — execute a baixa na Conciliação; retorno só nasce de baixa executada.",
      });
      continue;
    }
    const ineligible = returnIneligibilityReason(item);
    if (ineligible) {
      exceptions.push({
        decisionKey: item.decisionKey,
        side: item.side,
        documentNumber: item.documentNumber,
        counterpartyName: item.counterpartyName,
        missing: [],
        reason: ineligible,
      });
      continue;
    }
    if (item.alreadyExported && !options.includeAlreadyExported
        && !scopedExportedKeys?.has(item.decisionKey)) {
      excludedAlreadyExported.push(item);
      continue;
    }
    const missing = missingRequired(item);
    if (missing.length) {
      const labels = REQUIRED_LABELS[item.side];
      const guidance: string[] = [];
      if (missing.includes(labels.settlementDate)
          || missing.includes(labels.settlementAmount)) {
        guidance.push("Baixa sem data/valor registrado não vira linha — confira a baixa na Conciliação antes de gerar.");
      }
      if (missing.includes(labels.integrationCode)) {
        guidance.push("Código de Integração acima de 20 caracteres não é truncado nem omitido — corrija o código no Omie e ressincronize.");
      }
      exceptions.push({
        decisionKey: item.decisionKey,
        side: item.side,
        documentNumber: item.documentNumber,
        counterpartyName: item.counterpartyName,
        missing,
        reason: `Título vinculado, mas sem ${missing.join(", ")} no registro — sincronize o histórico Omie; se persistir, ajuste o cadastro na Omie.${guidance.length ? ` ${guidance.join(" ")}` : ""}`,
      });
    } else {
      valid.push(item);
    }
  }
  return { valid, exceptions, excludedConferences, excludedAlreadyExported, duplicatesRemoved };
}

export function buildReturnPreview(
  items: ReturnDecisionItem[],
  options: ClassifyReturnOptions = {}
): ReturnPreview {
  const classified = classifyReturnItems(items, options);
  const sides = {} as ReturnPreview["sides"];
  for (const side of ["payable", "receivable"] as const) {
    const rows = classified.valid.filter((item) => item.side === side);
    sides[side] = {
      rows: rows.length,
      totalAmountMinor: rows.reduce((sum, item) => sum + item.amountMinor, 0),
      totalSettlementMinor: rows.reduce(
        (sum, item) => sum + (item.settlementAmountMinor ?? 0), 0),
      exceptions: classified.exceptions.filter((item) => item.side === side),
      warnings: rows
        .filter((item) => unexplainedDivergenceMinor(item) !== 0)
        .map((item) => ({
          decisionKey: item.decisionKey,
          side: item.side,
          documentNumber: item.documentNumber,
          counterpartyName: item.counterpartyName,
          unexplainedMinor: unexplainedDivergenceMinor(item),
          reason: "Valor da Conta difere do valor baixado sem juros/multa/desconto registrados — confira se é desconto, tarifa da administradora ou baixa parcial antes de importar na Omie.",
        })),
      excludedConferences: classified.excludedConferences.filter(
        (item) => item.side === side).length,
      excludedAlreadyExported: classified.excludedAlreadyExported.filter(
        (item) => item.side === side).length,
    };
  }
  return {
    sides,
    duplicatesRemoved: classified.duplicatesRemoved,
    importWarning: RETURN_IMPORT_DUPLICATE_WARNING,
  };
}

/** ISO yyyy-mm-dd -> dd/mm/aaaa, formato da planilha oficial. */
export function isoToBrDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

type CellValue = string | number | null;

/**
 * Linha na ordem das colunas B.. do template (B = primeira nomeada).
 * Pagar: 61 colunas (B–BJ). Receber: 41 colunas (B–AP). Colunas fora do
 * mapeamento do contrato §6.1 ficam vazias — estado honesto.
 */
export function returnRowCells(item: ReturnDecisionItem): CellValue[] {
  const money = (minor: number | null) =>
    minor == null ? null : Math.round(minor) / 100;
  const counterparty = spreadsheetCounterpartyKey(item);
  const cells: CellValue[] = [
    // B Código de Integração (limite 20; truncar é proibido)
    item.integrationCode && item.integrationCode.length <= 20
      ? item.integrationCode
      : null,
    counterparty, // C Fornecedor/Cliente *
    item.category, // D Categoria *
    exactOmieAccountName(item.bankAccount), // E Conta Corrente * (nome exato no Omie)
    money(item.amountMinor), // F Valor da Conta *
    null, // G Vendedor
    null, // H Projeto
    isoToBrDate(item.issueDate), // I Data de Emissão
    isoToBrDate(item.registrationDate), // J Data de Registro *
    isoToBrDate(item.dueDate), // K Data de Vencimento *
    isoToBrDate(item.forecastDate), // L Data de Previsão
    isoToBrDate(item.settlementDate), // M Data do Pagamento/Recebimento
    money(item.settlementAmountMinor), // N Valor do Pagamento/Recebimento
    money(item.interestMinor), // O Juros
    money(item.fineMinor), // P Multa
    money(item.discountMinor), // Q Desconto
    isoToBrDate(item.reconciliationDate), // R Data de Conciliação
    item.observation, // S Observações
    item.documentType, // T Tipo de Documento
    item.documentNumber, // U Número do Documento
    item.installmentNumber, // V Parcela
    item.installmentCount, // W Total de Parcelas
  ];
  const totalColumns = item.side === "payable" ? 61 : 41;
  while (cells.length < totalColumns) cells.push(null);
  return cells;
}

// ---------------------------------------------------------------------------
// OOXML: injeta linhas na primeira aba preservando todo o restante do zip.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipEntry = { name: string; method: number; data: Buffer };

export function readZipEntries(buffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString("utf8", offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed);
    entries.push({ name, method, data });
    offset = dataStart + compressedSize;
  }
  if (!entries.length) throw new Error("template_invalido: zip vazio");
  return entries;
}

export function writeZipEntries(entries: ZipEntry[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const compressed = deflateRawSync(entry.data, { level: 9 });
    const crc = crc32(entry.data);
    const name = Buffer.from(entry.name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, compressed);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(compressed.length, 20);
    header.writeUInt32LE(entry.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function columnLetters(index: number): string {
  // index 0 = coluna B (primeira nomeada do template)
  let n = index + 2;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Preenche o template oficial com as linhas válidas a partir da linha 6
 * (cabeçalho na 5). Strings vão como inlineStr para não tocar no
 * sharedStrings; números como valor numérico ao centavo.
 */
export function fillReturnTemplate(
  template: Buffer,
  items: ReturnDecisionItem[]
): Buffer {
  const entries = readZipEntries(template);
  const sheet = entries.find((entry) => entry.name === "xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("template_invalido: sheet1 ausente");
  let xml = sheet.data.toString("utf8");

  if (!xml.includes('r="5"')) {
    throw new Error("template_invalido: cabeçalho linha 5 ausente");
  }
  // O template traz linhas pré-formatadas (estilo por célula) a partir da
  // linha 6: preenchemos dentro delas preservando o estilo; linha que não
  // existir é criada na posição certa. A linha "limite" do Receber, no
  // fim, fica intacta.
  items.forEach((item, rowIndex) => {
    const rowNumber = 6 + rowIndex;
    const values = returnRowCells(item);
    const rowPattern = new RegExp(`<row r="${rowNumber}"[^>]*>[\\s\\S]*?</row>`);
    const existing = rowPattern.exec(xml);
    let rowXml = existing ? existing[0] : `<row r="${rowNumber}"></row>`;
    values.forEach((value, colIndex) => {
      if (value == null || value === "") return;
      const ref = `${columnLetters(colIndex)}${rowNumber}`;
      const cellPattern = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
      const cellMatch = cellPattern.exec(rowXml);
      const style = cellMatch ? (/ s="(\d+)"/.exec(cellMatch[1])?.[0] ?? "") : "";
      const cellXml = typeof value === "number"
        ? `<c r="${ref}"${style}><v>${value}</v></c>`
        : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
      rowXml = cellMatch
        ? rowXml.replace(cellPattern, cellXml)
        : rowXml.replace("</row>", `${cellXml}</row>`);
    });
    if (existing) {
      xml = xml.replace(rowPattern, rowXml);
    } else {
      const nextRow = new RegExp(`<row r="(${rowNumber + 1}|[0-9]{2,})"`).exec(xml);
      const insertAt = nextRow ? nextRow.index : xml.indexOf("</sheetData>");
      xml = xml.slice(0, insertAt) + rowXml + xml.slice(insertAt);
    }
  });
  sheet.data = Buffer.from(xml, "utf8");
  return writeZipEntries(entries);
}

export const RETURN_TEMPLATE_FILES: Record<ReturnSide, string> = {
  payable: "Omie_Contas_Pagar_v1_1_5.xlsx",
  receivable: "Omie_Contas_Receber_v1_0_6.xlsx",
};
