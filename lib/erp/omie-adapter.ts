import {
  ERP_ADAPTER_CONTRACT_VERSION,
  type ErpAdapterDeclaration,
} from "./contract";

/**
 * Omie — primeiro adaptador certificado do contrato de adaptador ERP.
 *
 * Declara somente o que está provado em produção/QA. O comportamento
 * operacional não muda: leitura pela allowlist de lib/omie/read-only-policy,
 * registro local permanente, retorno em planilha oficial importado pelo
 * operador. Lacunas são nomeadas, nunca preenchidas com número inventado.
 */
export const OMIE_ERP_ADAPTER: ErpAdapterDeclaration = {
  adapterId: "omie",
  displayName: "Omie",
  contractVersion: ERP_ADAPTER_CONTRACT_VERSION,
  sourceSystem: "omie_api",
  capabilities: [
    "titles.open.read",
    "titles.settled.read",
    "titles.legal_name.read",
    "settlements.breakdown.read",
    "counterparties.read",
    "accounts.read",
    "categories.read",
    "products.read",
    "products.cost.read",
    "price_tables.read",
    "return.spreadsheet.generate",
    "change.date_filter",
  ],
  gaps: [
    {
      capability: "settlements.events.read",
      state: "partial",
      reason:
        "Composição de baixa lida de forma agregada; evento de liquidação por baixa aguarda gate da camada L2.",
    },
    {
      capability: "products.last_purchase.read",
      state: "absent",
      reason:
        "Omie entrega última compra zerada/ausente nos produtos sincronizados; declarado sem base, nunca inventado.",
    },
    {
      capability: "accounts.balance.read",
      state: "absent",
      reason:
        "Saldo atual por conta ainda não é fonte da Torre; liquidez não usa saldo inventado.",
    },
    {
      capability: "change.webhook",
      state: "unproven",
      reason:
        "Webhook de alteração de produto/preço não provado na fonte oficial; detecção é por checagem governada da plataforma.",
    },
    {
      capability: "categories.read",
      state: "partial",
      reason:
        "Categoria do título lida, mas classificação do movimento ainda incompleta; DRE/Resultado nomeia o não classificado.",
    },
  ],
  sync: {
    readOnly: true,
    localRegistry: true,
    incremental: true,
    governedConsumption: true,
    sanitizedLayerErrors: true,
  },
  returnRules: {
    importedBy: "operator",
    onlyExecutedOpenSettlements: true,
    conferencesExcluded: true,
    antiReemission: true,
    versionedTemplatePerWorkspace: true,
  },
};
