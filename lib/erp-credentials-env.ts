
/**
 * Resolves only organization-scoped environment variables.
 * Process-wide OMIE_APP_KEY / OMIE_APP_SECRET are intentionally ignored:
 * they cannot safely identify which tenant owns the external account.
 */
type OmieCredentials = { appKey: string; appSecret: string };

export function resolveOrgScopedOmieCredentialsFromEnv(
  organizationId: string,
  env: Record<string, string | undefined>
): OmieCredentials | null {
  const normalizedId = organizationId.trim().toUpperCase();
  if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[1-8][0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/.test(normalizedId)) return null;
  const orgSuffix = normalizedId.replace(/-/g, "_");
  const appKey = env[`OMIE_APP_KEY_${orgSuffix}`];
  const appSecret = env[`OMIE_APP_SECRET_${orgSuffix}`];
  if (!appKey || !appSecret) return null;
  return { appKey, appSecret };
}
