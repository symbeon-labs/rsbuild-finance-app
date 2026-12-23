export type IntelligenceEnvironment = "qa" | "sandbox" | "production";
export type IntelligenceAccessMode = "internal" | "beta" | "contractual";

export type IntelligenceOrganization = {
  slug: string;
  execution_environment?: string | null;
};

export type IntelligenceAssignmentPolicyInput = {
  access_mode: string;
  environments: string[];
};

export function organizationIntelligenceEnvironment(
  organization: IntelligenceOrganization
): IntelligenceEnvironment {
  if (organization.execution_environment === "production") return "production";
  if (organization.execution_environment === "sandbox") return "sandbox";
  if (organization.execution_environment === "qa") return "qa";
  return organization.slug.endsWith("_qa") || organization.slug.startsWith("rsbuild_qa_")
    ? "qa"
    : "production";
}

export function isIntelligenceEnvironmentCompatible(
  organization: IntelligenceOrganization,
  environment: IntelligenceEnvironment
): boolean {
  const organizationEnvironment = organizationIntelligenceEnvironment(organization);
  if (environment === "production") return organizationEnvironment === "production";
  return organizationEnvironment === "qa" || organizationEnvironment === "sandbox";
}

export function accessModeForIntelligenceEnvironment(
  current: IntelligenceAccessMode,
  environment: IntelligenceEnvironment
): IntelligenceAccessMode {
  return environment === "production" ? "contractual" : current;
}

export function canConfigureIntelligenceConnection(
  assignment: IntelligenceAssignmentPolicyInput | null | undefined
): boolean {
  if (!assignment) return false;
  if (assignment.environments.some((environment) => environment === "qa" || environment === "sandbox")) {
    return true;
  }
  return assignment.access_mode === "contractual" && assignment.environments.includes("production");
}
