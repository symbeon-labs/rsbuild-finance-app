export interface ProjectAccessInput {
  organizationRole?: string | null;
  directAccessLevel?: string | null;
}

/**
 * A contributor grant is a direct user-to-project assignment.
 * Tenant roles and platform authority remain separate.
 */
export function canContributeToProject(input: ProjectAccessInput): boolean {
  if (input.organizationRole === "owner" || input.organizationRole === "admin") return true;
  return input.directAccessLevel === "contributor";
}
