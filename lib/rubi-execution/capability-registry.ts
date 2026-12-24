import type { Environment } from "../platform-authorization";

export interface CapabilityDefinition {
  id: string;
  key: string;
  version: string;
  domain: "finance" | "reconciliation" | "logistics" | "governance";
  risk: "read" | "controlled" | "write";
  supportedEnvironments: Environment[];
  status: "active" | "in_development" | "planned";
}

/** Canonical capability registry. Grants refer to keys; tools and skills consume them. */
export const CAPABILITY_REGISTRY: readonly CapabilityDefinition[] = [
  { id: "cap.governance.executive_memo", key: "generate_executive_memo", version: "1.0.0", domain: "governance", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.finance.unclassified.read", key: "listar_lancamentos_sem_classificacao", version: "1.0.0", domain: "finance", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.finance.classification.propose", key: "sugerir_classificacao_lancamentos", version: "1.0.0", domain: "finance", risk: "write", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.finance.ofx.audit", key: "checar_importacao_ofx", version: "1.0.0", domain: "finance", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.reconciliation.match", key: "reconcile_bank_statement", version: "1.0.0", domain: "reconciliation", risk: "controlled", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.reconciliation.batch_settlement.propose", key: "build_batch_settlement", version: "1.0.0", domain: "reconciliation", risk: "write", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.logistics.protest_risk", key: "evaluate_protest_risk", version: "1.0.0", domain: "logistics", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.logistics.document_collection.propose", key: "gerar_lista_cobranca_documentos", version: "1.0.0", domain: "logistics", risk: "write", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.logistics.whatsapp_order.parse", key: "parse_whatsapp_order", version: "1.0.0", domain: "logistics", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.logistics.fleet.cubage", key: "compute_fleet_cubage", version: "1.0.0", domain: "logistics", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.logistics.nfe.audit", key: "audit_sefaz_nfe_key", version: "1.0.0", domain: "logistics", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.governance.identity.audit", key: "ler_acessos_auditoria", version: "1.0.0", domain: "governance", risk: "read", supportedEnvironments: ["qa", "production", "sandbox"], status: "active" },
  { id: "cap.governance.omie_mcp.read", key: "omie_mcp_read", version: "1.0.0", domain: "governance", risk: "read", supportedEnvironments: ["qa"], status: "active" }
] as const;

export function findCapability(key: string): CapabilityDefinition | undefined {
  return CAPABILITY_REGISTRY.find((item) => item.key === key);
}

export function hasCapability(key: string, environment?: Environment | null): boolean {
  const capability = findCapability(key);
  return Boolean(capability && capability.status === "active" && environment && capability.supportedEnvironments.includes(environment));
}
