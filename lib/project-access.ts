export type ProjectGrantLevel = "viewer" | "contributor";

export interface ProjectAccessInput {
  organizationRole?: string | null;
  platformAdministrator?: boolean;
  directAccessLevel?: string | null;
  organizationAccessLevel?: string | null;
}

/**
 * A contributor grant is scoped to one project (or to one project shared
 * with an organization). Tenant roles and platform authority remain separate.
 */
export function canContributeToProject(input: ProjectAccessInput): boolean {
  if (input.platformAdministrator === true) return true;
  if (input.organizationRole === "owner" || input.organizationRole === "admin") return true;
  return input.directAccessLevel === "contributor"
    || input.organizationAccessLevel === "contributor";
}
