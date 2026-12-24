import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { isRsbuildPlatformAdmin } from "@/lib/api/platform-admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { getAdminClient } from "@/lib/supabase/admin";
import { whatsappConfigStatus, whatsappLockedView } from "@/lib/rubi-whatsapp-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * Local de configuração do WhatsApp na Central da Rubi.
 * Em desenvolvimento: cliente vê só o cadeado; configuração e estado
 * da conexão são bastidor RSBUILD. Segredo nunca sai nesta resposta —
 * só presença/ausência de cada peça. QA primeiro.
 */
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId);
  if (!guard.ok) return guard.response;

  const admin = getAdminClient();
  if (!admin) return NextResponse.json(whatsappLockedView(), { status: 200, headers: noStore });

  const platformAdmin = await isRsbuildPlatformAdmin(admin, guard.ctx.userId);
  if (!platformAdmin) {
    return NextResponse.json(whatsappLockedView(), { status: 200, headers: noStore });
  }

  const [{ data: org }, { data: identities }, { data: lastMessage }, { data: auditConfig }] =
    await Promise.all([
      admin.from("organizations").select("slug").eq("id", organizationId).maybeSingle(),
      admin.from("rubi_whatsapp_identities").select("status")
        .eq("organization_id", organizationId).limit(1000),
      admin.from("rubi_whatsapp_messages").select("created_at, status")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("rubi_whatsapp_daily_audit_config")
        .select("enabled, local_time, timezone").eq("organization_id", organizationId).maybeSingle()
    ]);

  const identityCounts: Record<string, number> = {};
  for (const row of identities ?? []) {
    identityCounts[row.status] = (identityCounts[row.status] ?? 0) + 1;
  }

  await recordAuditEvent({
    organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
    eventType: "rubi.whatsapp.config_viewed", entityType: "rubi_whatsapp",
    metadata: { executes: false }
  });

  return NextResponse.json({
    ...whatsappConfigStatus(process.env, false),
    organizationSlug: org?.slug ?? null,
    qaFirst: (org?.slug ?? "").endsWith("_qa"),
    identityCounts,
    lastMessageAt: lastMessage?.created_at ?? null,
    dailyAudit: auditConfig ?? { enabled: false, local_time: "09:30", timezone: "America/Bahia" }
  }, { status: 200, headers: noStore });
}
