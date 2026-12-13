import { operationalSlugForQa } from "./organization-slug";

/**
 * Camadas de configuração do RSBUILD OS.
 *
 * global   — código único, vale para toda organização no deploy.
 * template — ponto de partida de uma empresa nova; ainda não é copiado de um cliente.
 * tenant   — dado ou regra daquela organização. QA e operacional são tenants distintos.
 */
export type ConfigLayer = "global" | "template" | "tenant";

export type PromotionPath =
  | "deploy"
  | "manual-template"
  | "explicit-review"
  | "not-implemented";

export interface EnvironmentConfigEntry {
  id: string;
  layer: ConfigLayer;
  promotion: PromotionPath;
  location: string;
  summary: string;
}

export const ENVIRONMENT_CONFIG_CATALOG: readonly EnvironmentConfigEntry[] = [
  {
    id: "reconciliation-engine",
    layer: "global",
    promotion: "deploy",
    location: "lib/reconciliation.ts",
    summary: "Motor de correspondência. Entra em todos os workspaces quando o deploy de main chega."
  },
  {
    id: "counterparty-detection",
    layer: "global",
    promotion: "deploy",
    location: "lib/counterparty-detection.ts",
    summary: "Detecção de contrapartes. Não há cópia de QA para operacional: a regra é o código."
  },
  {
    id: "dre-chart",
    layer: "global",
    promotion: "deploy",
    location: "lib/dre-engine.ts",
    summary: "Plano de contas padrão da DRE (dre-rules-v1). Classificações gravadas continuam por organização."
  },
  {
    id: "bank-alias-normalization",
    layer: "global",
    promotion: "deploy",
    location: "lib/financial-account-aliases.ts",
    summary: "Normalização de alias bancário. A conta em si vive em financial_accounts."
  },
  {
    id: "import-parsers",
    layer: "global",
    promotion: "deploy",
    location: "lib/data-intake-validation.ts",
    summary: "Validação de OFX, CSV, XLS e XLSX e o fluxo de Data Intake."
  },
  {
    id: "capability-catalog",
    layer: "template",
    promotion: "manual-template",
    location: "public.capability_catalog",
    summary: "Catálogo único de módulos. A licença de cada empresa é outra linha, por organização e ambiente."
  },
  {
    id: "new-organization-checklist",
    layer: "template",
    promotion: "manual-template",
    location: "scripts/provision-organization.ts",
    summary: "Checklist idempotente para criar a organização. Não copia Mundo do Sabor."
  },
  {
    id: "capability-licenses",
    layer: "tenant",
    promotion: "explicit-review",
    location: "public.organization_capability_licenses",
    summary: "Licença concedida no QA não libera o operacional. São organization_id diferentes."
  },
  {
    id: "bank-accounts",
    layer: "tenant",
    promotion: "explicit-review",
    location: "public.financial_accounts",
    summary: "Contas reais do operacional não devem ser substituídas pelas contas sintéticas do QA."
  },
  {
    id: "relationships",
    layer: "tenant",
    promotion: "explicit-review",
    location: "public.organization_relationships",
    summary: "Clientes e fornecedores cadastrados. A detecção é global; o cadastro é do tenant."
  },
  {
    id: "erp-export-mapping",
    layer: "tenant",
    promotion: "explicit-review",
    location: "public.erp_export_configs",
    summary: "Mapeamento de colunas de exportação. Pode ser revisado e então copiado à mão; o produto não copia."
  },
  {
    id: "data-source-configuration",
    layer: "tenant",
    promotion: "explicit-review",
    location: "public.data_sources.configuration",
    summary: "Configuração de origem de importação, por organização."
  },
  {
    id: "omie-credentials",
    layer: "tenant",
    promotion: "not-implemented",
    location: "public.organization_erp_credentials",
    summary: "Credencial da empresa no cofre. A consulta somente leitura não usa OMIE_APP_KEY global, nem no Mundo do Sabor."
  },
  {
    id: "branding",
    layer: "tenant",
    promotion: "not-implemented",
    location: "public.organization_branding",
    summary: "Marca do workspace. Presets visuais de slug conhecido ficam no código e não migram sozinhos."
  },
  {
    id: "operational-movements",
    layer: "tenant",
    promotion: "not-implemented",
    location: "public.financial_records, receivable_titles, payable_titles, organization_documents",
    summary: "Lançamentos, títulos e documentos. Homologação não promove esse dado para produção."
  }
];

export function configEntries(layer: ConfigLayer): EnvironmentConfigEntry[] {
  return ENVIRONMENT_CONFIG_CATALOG.filter((entry) => entry.layer === layer);
}

/** Não existe rotina que copie configuração do QA para o operacional. O deploy só publica código global. */
export function isQaToOperationalPromotionImplemented(): boolean {
  return false;
}

export function describeQaOperationalPair(qaSlug: string): { qaSlug: string; operationalSlug: string } | null {
  const operationalSlug = operationalSlugForQa(qaSlug);
  if (!operationalSlug) return null;
  return { qaSlug, operationalSlug };
}
