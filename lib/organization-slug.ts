/** Formato canônico de `organizations.slug` (migration 20261110120135). */
export const CANONICAL_ORGANIZATION_SLUG = /^[a-z][a-z0-9_]{1,62}$/;

export function isCanonicalOrganizationSlug(slug: string | null | undefined): slug is string {
  return typeof slug === "string" && CANONICAL_ORGANIZATION_SLUG.test(slug);
}

/**
 * Workspace de homologação: slug termina em `_qa`.
 * Faixas `*_qa_*` (alpha/beta) também são QA, mas não formam par operacional.
 */
export function isQaWorkspaceSlug(slug: string | null | undefined): boolean {
  return typeof slug === "string" && /_qa$/i.test(slug);
}

/** `mundo_sabor_qa` → `mundo_sabor`. Não inventa par para slugs fora do formato. */
export function operationalSlugForQa(qaSlug: string): string | null {
  if (!isQaWorkspaceSlug(qaSlug)) return null;
  const operational = qaSlug.slice(0, -3);
  return isCanonicalOrganizationSlug(operational) ? operational : null;
}

export type OrganizationWorkspaceKind = "qa" | "holding" | "distribution" | "industry" | "company";

/** Rótulo de apresentação. Não autoriza módulo nem consulta Omie. */
export function organizationWorkspaceKind(slug: string): OrganizationWorkspaceKind {
  if (isQaWorkspaceSlug(slug)) return "qa";
  if (slug === "rsbuild") return "holding";
  if (slug === "hub_acai") return "distribution";
  if (slug === "mundo_sabor") return "industry";
  return "company";
}
