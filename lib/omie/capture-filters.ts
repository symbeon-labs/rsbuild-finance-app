/**
 * Filtros de captura Omie — registro declarativo (contrato de extração §3/§6).
 *
 * Capacidade de criar/ajustar filtros por camada: quais métodos entram,
 * com quais parâmetros, quais campos do registro permanente cada um
 * alimenta e de qual campo da Omie cada um vem. Campo necessário ao
 * fluxo/planilha sem origem mapeada é lacuna declarada aqui — nunca
 * buraco silencioso. Cobertura real = campos necessários com origem
 * mapeada ÷ campos necessários (lote 5: lacuna declarada NÃO conta como
 * cobertura — somar mapeados+lacunas era tautológico, sempre 100%). Lacuna
 * continua listada com motivo, e o relatório por camada é verificável no
 * QA antes de promover.
 */
import { OMIE_READ_ENDPOINTS } from "./read-only-policy";
import { isRawOmieCode, type SyncedTitleRow } from "./title-sync";
import { isCounterpartyPlaceholder, isInventedCategory } from "./title-quality";

export type CaptureFieldStatus = "mapped" | "gap";

export type CaptureField = {
  /** Campo no registro permanente / planilha. */
  field: string;
  label: string;
  /** Campo de origem na Omie; null quando é lacuna declarada. */
  source: string | null;
  /** Para que o fluxo precisa: conciliação, planilha, ambos. */
  neededFor: Array<"conciliacao" | "planilha">;
  status: CaptureFieldStatus;
  /** Obrigatório na planilha oficial (*). */
  requiredInSpreadsheet?: boolean;
  gapNote?: string;
};

export type CaptureLayer = {
  id: string;
  label: string;
  methods: Array<{
    path: string;
    call: string;
    /** Parâmetros declarativos do filtro de captura. */
    params: Record<string, string>;
  }>;
  fields: CaptureField[];
};

const titleFields = (sideLabel: string): CaptureField[] => [
  { field: "counterparty_name", label: sideLabel, source: "codigo_cliente_fornecedor → ListarClientes.nome_fantasia (exibição; fallback razao_social)", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "counterparty_legal_name", label: "Razão social da contraparte", source: "ListarClientes.razao_social", neededFor: ["conciliacao"], status: "mapped" },
  { field: "counterparty_doc", label: "Documento da contraparte", source: "ListarClientes.cnpj_cpf", neededFor: ["conciliacao"], status: "mapped" },
  { field: "counterparty_code", label: "Código Omie da contraparte", source: "codigo_cliente_fornecedor", neededFor: ["conciliacao"], status: "mapped" },
  { field: "category", label: "Categoria nomeada", source: "codigo_categoria → ListarCategorias.descricao", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "category_code", label: "Código da categoria", source: "codigo_categoria", neededFor: ["conciliacao"], status: "mapped" },
  { field: "bank_account", label: "Conta corrente nomeada", source: "id_conta_corrente → ListarContasCorrentes.descricao", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "bank_account_code", label: "Código da conta corrente", source: "id_conta_corrente", neededFor: ["conciliacao"], status: "mapped" },
  { field: "amount_minor", label: "Valor da Conta", source: "valor_documento", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "issue_date", label: "Data de Emissão", source: "data_emissao", neededFor: ["planilha"], status: "mapped" },
  { field: "registration_date", label: "Data de Registro", source: "data_registro (data_entrada na escrita)", neededFor: ["planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "due_date", label: "Data de Vencimento", source: "data_vencimento", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
  { field: "forecast_date", label: "Data de Previsão", source: "data_previsao", neededFor: ["planilha"], status: "mapped" },
  { field: "document_number", label: "Número do Documento", source: "numero_documento / numero_documento_fiscal", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "installment_number", label: "Parcela", source: "numero_parcela (001/003)", neededFor: ["planilha"], status: "mapped" },
  { field: "installment_count", label: "Total de Parcelas", source: "numero_parcela (001/003)", neededFor: ["planilha"], status: "mapped" },
  { field: "omie_observation", label: "Observações do título", source: "observacao com exibir_obs=S", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "document_type", label: "Tipo de Documento (descrição)", source: null, neededFor: ["planilha"], status: "gap", gapNote: "codigo_tipo_documento é capturado; a descrição exige listagem de tipos ainda não validada contra resposta real — coluna fica vazia, nunca código no lugar da descrição." },
  { field: "integration_code", label: "Código de Integração", source: "codigo_lancamento_integracao (limite 20 do template; ausente fica vazio)", neededFor: ["planilha"], status: "mapped" },
];

const settlementFields: CaptureField[] = [
  { field: "settlement_date", label: "Data do Pagamento/Recebimento", source: "pagamento/recebimento.data · data_pagamento/data_baixa", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "settlement_amount", label: "Valor do Pagamento/Recebimento", source: "pagamento/recebimento.valor · valor_pago", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "settlement_interest_minor", label: "Juros", source: "ListarMovimentos detalhes.nJuros", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "settlement_fine_minor", label: "Multa", source: "ListarMovimentos detalhes.nMulta", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "settlement_discount_minor", label: "Desconto", source: "ListarMovimentos detalhes.nDesconto", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "settlement_observation", label: "Observação da baixa", source: "pagamento/recebimento.observacao com exibir_obs=S", neededFor: ["conciliacao", "planilha"], status: "mapped" },
  { field: "reconciliation_date", label: "Data de Conciliação", source: "decisão registrada no RSBUILD (não vem da Omie)", neededFor: ["planilha"], status: "mapped" },
  { field: "payment_method", label: "Forma de Pagamento / NSU / código de barras", source: null, neededFor: ["planilha"], status: "gap", gapNote: "Fora do escopo atual da conciliação; só entra com uso declarado e campo validado contra resposta real." },
  { field: "settlement_events", label: "Baixas detalhadas como evento (múltiplas por título)", source: null, neededFor: ["conciliacao"], status: "gap", gapNote: "Quebra juros/multa/desconto vem de ListarMovimentos (detalhes) na sincronização do histórico; ListarRecebimentosRealizados só devolve valor total, sem quebra." },
];

export const OMIE_CAPTURE_LAYERS: CaptureLayer[] = [
  {
    id: "titulos-abertos",
    label: "Títulos abertos e parciais",
    methods: [
      { ...OMIE_READ_ENDPOINTS.payables, params: { filtrar_apenas_titulos_em_aberto: "S", exibir_obs: "S", apenas_importado_api: "N" } },
      { ...OMIE_READ_ENDPOINTS.receivables, params: { filtrar_apenas_titulos_em_aberto: "S", exibir_obs: "S", apenas_importado_api: "N" } },
    ],
    fields: [...titleFields("Fornecedor/Cliente"), ...settlementFields],
  },
  {
    id: "historico-liquidado",
    label: "Histórico liquidado (exato · conferir)",
    methods: [
      { ...OMIE_READ_ENDPOINTS.payables, params: { filtrar_por_status: "LIQUIDADO", exibir_obs: "S", apenas_importado_api: "N" } },
      { ...OMIE_READ_ENDPOINTS.receivables, params: { filtrar_por_status: "LIQUIDADO", exibir_obs: "S", apenas_importado_api: "N" } },
    ],
    fields: [...titleFields("Fornecedor/Cliente"), ...settlementFields],
  },
  {
    id: "contrapartes",
    label: "Contrapartes (consulta auxiliar)",
    methods: [
      { ...OMIE_READ_ENDPOINTS.clients, params: { clientesPorCodigo: "<códigos dos títulos, lote de 100>", apenas_importado_api: "N" } },
    ],
    fields: [
      { field: "counterparty_name", label: "Nome fantasia (exibição; fallback razão social)", source: "nome_fantasia / razao_social", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
      { field: "counterparty_legal_name", label: "Razão social (casar/buscar pelos dois nomes)", source: "razao_social", neededFor: ["conciliacao"], status: "mapped" },
      { field: "counterparty_doc", label: "CPF/CNPJ", source: "cnpj_cpf", neededFor: ["conciliacao"], status: "mapped" },
    ],
  },
  {
    id: "categorias",
    label: "Categorias (consulta auxiliar)",
    methods: [{ ...OMIE_READ_ENDPOINTS.categories, params: {} }],
    fields: [
      { field: "category", label: "Descrição da categoria", source: "descricao por codigo", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
      { field: "category_nature", label: "Natureza/árvore da categoria", source: null, neededFor: ["conciliacao"], status: "gap", gapNote: "Registro de categorias com natureza ainda não estruturado (§3.5); hoje só código→nome." },
    ],
  },
  {
    id: "contas",
    label: "Contas correntes (consulta auxiliar)",
    methods: [{ ...OMIE_READ_ENDPOINTS.accounts, params: { apenas_importado_api: "N" } }],
    fields: [
      { field: "bank_account", label: "Nome da conta corrente", source: "descricao por nCodCC", neededFor: ["conciliacao", "planilha"], status: "mapped", requiredInSpreadsheet: true },
      { field: "account_balance", label: "Saldo Omie por conta × extrato", source: null, neededFor: ["conciliacao"], status: "gap", gapNote: "Snapshot de saldo ainda não extraído (§3.6); divergência de fechamento aguarda essa camada." },
    ],
  },
];

export type CaptureCoverage = {
  layers: Array<{
    id: string;
    label: string;
    neededFields: number;
    mappedFields: number;
    /** Cobertura real: mapeados ÷ necessários. Lacuna não conta. */
    mappedPercent: number;
    gaps: Array<{ field: string; label: string; gapNote?: string }>;
  }>;
  neededFields: number;
  mappedFields: number;
  gapFields: number;
  /** Cobertura real total: mapeados ÷ necessários. */
  mappedPercent: number;
};

/** Cobertura real (mapeados/necessários) + lacunas declaradas à parte. */
export function captureCoverage(layers: CaptureLayer[] = OMIE_CAPTURE_LAYERS): CaptureCoverage {
  const report = layers.map((layer) => {
    const needed = layer.fields.length;
    const mapped = layer.fields.filter((field) => field.status === "mapped").length;
    const gaps = layer.fields
      .filter((field) => field.status === "gap")
      .map((field) => ({ field: field.field, label: field.label, gapNote: field.gapNote }));
    return {
      id: layer.id,
      label: layer.label,
      neededFields: needed,
      mappedFields: mapped,
      mappedPercent: needed ? Math.round((mapped / needed) * 100) : 100,
      gaps,
    };
  });
  const neededFields = report.reduce((sum, layer) => sum + layer.neededFields, 0);
  const mappedFields = report.reduce((sum, layer) => sum + layer.mappedFields, 0);
  const gapFields = report.reduce((sum, layer) => sum + layer.gaps.length, 0);
  return {
    layers: report,
    neededFields,
    mappedFields,
    gapFields,
    mappedPercent: neededFields
      ? Math.round((mappedFields / neededFields) * 100)
      : 100,
  };
}

export type CaptureSignal = {
  field: string;
  label: string;
  filled: number;
  total: number;
  /** Campo necessário vindo vazio/cru: sinalizar, nunca falhar em silêncio. */
  warning: string | null;
};

/**
 * Sinalização em tempo de sincronização: campo necessário vazio ou cru
 * (código sem nome, placeholder) vira aviso contável no relatório da
 * sincronização, para o QA enxergar antes de promover.
 */
export function captureSignals(rows: SyncedTitleRow[]): CaptureSignal[] {
  const total = rows.length;
  const count = (predicate: (row: SyncedTitleRow) => boolean) =>
    rows.filter(predicate).length;
  const signal = (
    field: string,
    label: string,
    filled: number,
    warnWhen: (filledCount: number) => boolean,
    warning: string
  ): CaptureSignal => ({
    field,
    label,
    filled,
    total,
    warning: total > 0 && warnWhen(filled) ? warning : null,
  });
  return [
    signal("counterparty_name", "Contraparte nomeada",
      count((row) => !!row.counterparty_name && !isCounterpartyPlaceholder(row.counterparty_name) && !isRawOmieCode(row.counterparty_name)),
      (filled) => filled < total,
      "Contraparte sem nome resolvido — obrigatório da planilha falha nessas linhas."),
    signal("category", "Categoria nomeada",
      count((row) => !!row.category && !isRawOmieCode(row.category) && !isInventedCategory(row.category)),
      (filled) => filled < total,
      "Categoria ausente/crua/inventada pelo lado — consulta auxiliar de categorias não resolveu; persiste null sinalizado."),
    signal("bank_account", "Conta corrente nomeada",
      count((row) => !!row.bank_account && !isRawOmieCode(row.bank_account)),
      (filled) => filled < total,
      "Conta crua (código sem nome) — consulta auxiliar de contas não resolveu."),
    signal("registration_date", "Data de Registro",
      count((row) => !!row.registration_date),
      (filled) => filled < total,
      "Data de Registro ausente na resposta — obrigatório da planilha vira exceção."),
    signal("omie_observation", "Observação do título (exibir_obs)",
      count((row) => !!row.omie_observation),
      () => false,
      ""),
  ];
}

export type EnrichmentGate = {
  total: number;
  /** Percentuais medidos sobre as linhas sincronizadas (0-100, 1 casa). */
  counterpartyNamePercent: number;
  categoryPercent: number;
  bankAccountPercent: number;
  registrationDatePercent: number;
  thresholds: { counterpartyName: number; category: number; bankAccount: number };
  /** Gate do contrato de extração: nome ≥99%, categoria/conta nomeadas 100%
   *  quando o código existe na origem. Abaixo disso, não promover sem
   *  decisão nomeada — placeholder/código cru não é estado final. */
  passed: boolean;
  failures: string[];
};

const pct = (filled: number, total: number) =>
  total ? Math.round((filled / total) * 1000) / 10 : 100;

export function enrichmentGate(rows: SyncedTitleRow[]): EnrichmentGate {
  const total = rows.length;
  const nameFilled = rows.filter((row) =>
    !!row.counterparty_name && !isCounterpartyPlaceholder(row.counterparty_name) &&
    !isRawOmieCode(row.counterparty_name)).length;
  // Categoria/conta só são exigidas quando a origem traz o código; sem
  // código, null sinalizado não reprova o gate (não há o que resolver).
  const categoryNeeded = rows.filter((row) => !!row.category_code);
  const categoryFilled = categoryNeeded.filter((row) =>
    !!row.category && !isRawOmieCode(row.category) && !isInventedCategory(row.category)).length;
  const accountNeeded = rows.filter((row) => row.bank_account_code != null);
  const accountFilled = accountNeeded.filter((row) =>
    !!row.bank_account && !isRawOmieCode(row.bank_account)).length;
  const thresholds = { counterpartyName: 99, category: 100, bankAccount: 100 };
  const gate: EnrichmentGate = {
    total,
    counterpartyNamePercent: pct(nameFilled, total),
    categoryPercent: pct(categoryFilled, categoryNeeded.length),
    bankAccountPercent: pct(accountFilled, accountNeeded.length),
    registrationDatePercent: pct(rows.filter((row) => !!row.registration_date).length, total),
    thresholds,
    passed: true,
    failures: []
  };
  if (gate.counterpartyNamePercent < thresholds.counterpartyName) {
    gate.failures.push(`counterparty_name ${gate.counterpartyNamePercent}% < ${thresholds.counterpartyName}%`);
  }
  if (gate.categoryPercent < thresholds.category) {
    gate.failures.push(`category ${gate.categoryPercent}% < ${thresholds.category}%`);
  }
  if (gate.bankAccountPercent < thresholds.bankAccount) {
    gate.failures.push(`bank_account ${gate.bankAccountPercent}% < ${thresholds.bankAccount}%`);
  }
  gate.passed = gate.failures.length === 0;
  return gate;
}
