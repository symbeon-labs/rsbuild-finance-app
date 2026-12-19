import type { EnabledModulesConfig } from "../../app/types/workspace";
import type { Environment } from "../platform-authorization";
import type { RubiWorkspaceContext } from "../rubi-context";
import { resolveContextualSkills } from "../rubi-context";
import { hasCapability } from "./capability-registry";
import { RUBI_TOOL_REGISTRY, type RubiToolDefinition } from "./tool-registry";
import { findRubiSkill } from "./skill-registry";

export interface LicenseRow {
  capability_key: string;
  license_status: string;
  operational_status: string;
  entitled_environments: string[] | null;
  expires_at: string | null;
}

export function modulesFromLicenses(environment: Environment | null, rows: LicenseRow[], now = new Date()): EnabledModulesConfig {
  const enabled = new Set<string>();
  for (const row of rows) {
    const expiry = row.expires_at ? Date.parse(row.expires_at) : null;
    const validUntil = expiry === null || (Number.isFinite(expiry) && expiry > now.getTime());
    const environments = row.entitled_environments ?? [];
    if (
      environment !== null &&
      row.license_status === "granted" &&
      row.operational_status === "active" &&
      environments.includes(environment) &&
      validUntil
    ) {
      enabled.add(row.capability_key);
    }
  }
  return {
    finance: enabled.has("finance"),
    reconciliation: enabled.has("reconciliation"),
    logistics: enabled.has("logistics"),
    audit: enabled.has("audit")
  };
}

/** Contexto usado para escolher ferramentas. Nunca repassa selectedReconciliation. */
export function workspaceForTools(input: {
  organizationId: string;
  organizationSlug: string;
  environment?: Environment | null;
  userRole: string;
  userEmail?: string | null;
  enabledModules: EnabledModulesConfig;
  companyName?: string;
  currentSection?: RubiWorkspaceContext["currentSection"];
}): RubiWorkspaceContext {
  return {
    organizationId: input.organizationId,
    organizationSlug: input.organizationSlug,
    environment: input.environment ?? undefined,
    companyName: input.companyName,
    currentSection: input.currentSection,
    enabledModules: input.enabledModules,
    userRole: input.userRole,
    userEmail: input.userEmail ?? undefined
  };
}

export function toolsVisibleForContext(
  context: RubiWorkspaceContext | undefined,
  grantedCapabilities: readonly string[]
): RubiToolDefinition[] {
  const skills = new Set(resolveContextualSkills(context).map((skill) => skill.id));
  const granted = new Set(grantedCapabilities);
  return RUBI_TOOL_REGISTRY.filter((tool) => tool.status === "implementada" && skills.has(tool.skillId) && Boolean(findRubiSkill(tool.skillId)) && granted.has(tool.capability) && hasCapability(tool.capability, context?.environment));
}
