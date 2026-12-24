import type { getAdminClient } from "@/lib/supabase/admin";

type AdminClient = NonNullable<ReturnType<typeof getAdminClient>>;

/**
 * Papel RSBUILD (bastidor): owner/admin da organização rsbuild ou
 * administrador de plataforma registrado. Fail-closed em qualquer erro.
 */
export async function isRsbuildPlatformAdmin(admin: AdminClient, userId: string): Promise<boolean> {
  try {
    const [{ data: membership }, { data: platformAdmin }] = await Promise.all([
      admin.from("organization_memberships")
        .select("role, organizations!inner(slug)")
        .eq("user_id", userId)
        .in("role", ["owner", "admin"])
        .eq("organizations.slug", "rsbuild")
        .maybeSingle(),
      admin.from("platform_administrators")
        .select("user_id").eq("user_id", userId).is("revoked_at", null).maybeSingle()
    ]);
    return Boolean(membership || platformAdmin);
  } catch {
    return false;
  }
}
