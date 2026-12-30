import { formatActorLabel } from "@/lib/actor-label";

export type ResolvedActor = { name: string | null; email: string | null; role: string | null; customTitle: string | null; label: string };

/** Resolução única nome+papel do ator, reaproveitada por auditoria e decisões. */
export async function resolveActors(admin: any, organizationId: string, actorIds: Array<string | null | undefined>): Promise<Map<string, ResolvedActor>> {
  const result = new Map<string, ResolvedActor>();
  const ids = [...new Set(actorIds.filter((id): id is string => Boolean(id)))].slice(0, 50);
  if (!admin || !ids.length) return result;
  const roles = new Map<string, { role: string | null; customTitle: string | null }>();
  try {
    const { data } = await admin.from("organization_memberships")
      .select("user_id, role, custom_title")
      .eq("organization_id", organizationId).in("user_id", ids);
    for (const row of data ?? []) roles.set(row.user_id, { role: row.role ?? null, customTitle: row.custom_title ?? null });
  } catch { /* papel é complemento; nome segue */ }
  await Promise.all(ids.map(async (id) => {
    let name: string | null = null; let email: string | null = null;
    try {
      const { data } = await admin.auth.admin.getUserById(id);
      name = data.user?.user_metadata?.full_name || data.user?.user_metadata?.name || null;
      email = data.user?.email ?? null;
    } catch { /* ator antigo sem cadastro legível */ }
    const role = roles.get(id) ?? { role: null, customTitle: null };
    result.set(id, { name, email, ...role, label: formatActorLabel({ name, email, ...role }) });
  }));
  return result;
}
