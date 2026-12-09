import type { EnabledModulesConfig, ModuleType, NavSection } from "../app/types/workspace.js";

/** Returns the licensed capability required by a tenant route; null means shared workspace navigation. */
export function getRequiredModuleForSection(section: NavSection): ModuleType | null {
  if (section === "visao-geral" || section === "movimentacoes" || section === "operacoes-lote" || section === "importacoes" || section === "ciclo-mensal" || section === "integracao-omie") return "finance";
  if (section === "relatorios") return "audit";
  if (section === "conciliacao" || section === "baixas") return "reconciliation";
  if (section === "pedidos-ha" || section === "canhotos") return "logistics";
  if (section === "torre-controle" || section === "auditoria" || section === "agentes" || section === "acessos") return "audit";
  return null;
}

export function canAccessWorkspaceSection(section: NavSection, modules: EnabledModulesConfig): boolean {
  const required = getRequiredModuleForSection(section);
  return required === null || modules[required] === true;
}

/**
 * Sincronização direta via API do Omie ERP permanece restrita aos ambientes
 * QA/Sandbox até conclusão da validação operacional em QA.
 */
export function isOmieApiSyncEnabledForSlug(organizationSlug?: string | null): boolean {
  if (!organizationSlug) return false;
  const normalized = organizationSlug.trim().toLowerCase();
  return normalized.endsWith("_qa") || normalized.includes("sandbox");
}

/** Consulta de produção, somente leitura. Não libera sincronização nem outros tenants. */
const OMIE_PRODUCTION_READ_ONLY_SLUGS = new Set(["mundo_sabor", "mundo-do-sabor"]);

export function isOmieProductionReadOnlySlug(organizationSlug?: string | null): boolean {
  if (!organizationSlug) return false;
  return OMIE_PRODUCTION_READ_ONLY_SLUGS.has(organizationSlug.trim().toLowerCase());
}
