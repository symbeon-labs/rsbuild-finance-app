import type { EnabledModulesConfig, ModuleType, NavSection } from "../app/types/workspace.js";

/** Returns the licensed capability required by a tenant route; null means shared workspace navigation. */
export function getRequiredModuleForSection(section: NavSection): ModuleType | null {
  if (section === "visao-geral" || section === "movimentacoes" || section === "precificacao") return "finance";
  if (section === "relatorios") return "audit";
  if (section === "conciliacao" || section === "baixas" || section === "integracao-omie" || section === "operacoes-lote" || section === "importacoes" || section === "ciclo-mensal") return "reconciliation";
  if (section === "pedidos-ha" || section === "canhotos") return "logistics";
  if (section === "torre-controle" || section === "auditoria" || section === "agentes" || section === "acessos") return "audit";
  return null;
}

export function canAccessWorkspaceSection(section: NavSection, modules: EnabledModulesConfig): boolean {
  const required = getRequiredModuleForSection(section);
  return required === null || modules[required] === true;
}

/**
 * Sincronização direta via API do Omie: QA/Sandbox e tenants operacionais
 * promovidos após homologação no QA correspondente (Mundo do Sabor em
 * 2026-12-19, bateria FIN-001..008 8/8).
 */
const OMIE_SYNC_PROMOTED_SLUGS = new Set(["mundo_sabor", "mundo-do-sabor"]);

export function isOmieApiSyncEnabledForSlug(organizationSlug?: string | null): boolean {
  if (!organizationSlug) return false;
  const normalized = organizationSlug.trim().toLowerCase();
  return normalized.endsWith("_qa") || normalized.includes("sandbox") || OMIE_SYNC_PROMOTED_SLUGS.has(normalized);
}

/** Consulta de produção, somente leitura. Não libera sincronização nem outros tenants. */
const OMIE_PRODUCTION_READ_ONLY_SLUGS = new Set(["mundo_sabor", "mundo-do-sabor"]);

export function isOmieProductionReadOnlySlug(organizationSlug?: string | null): boolean {
  if (!organizationSlug) return false;
  return OMIE_PRODUCTION_READ_ONLY_SLUGS.has(organizationSlug.trim().toLowerCase());
}
