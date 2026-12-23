import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { runMotherDecisionFlow } from "@/lib/mother-decision-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

/**
 * Despertar manual da Rubi mãe ("Consultar decisão"). Só admin de
 * plataforma owner/admin da mãe; o núcleo fato→Decisão→Conversa→proposta
 * é o mesmo do cron, em lib/mother-decision-flow.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403, ...NO_STORE });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401, ...NO_STORE });
  }
  if (!consumeRateLimit(`${user.id}:/api/rubi/mother-jev-decision`, 10)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, ...NO_STORE });
  }

  const { data: isPlatformAdministrator, error: platformAdminError } =
    await supabase.rpc("is_platform_administrator");
  if (platformAdminError || isPlatformAdministrator !== true) {
    return NextResponse.json({ error: "mother_governance_forbidden" }, { status: 403, ...NO_STORE });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "governance_unavailable" }, { status: 502, ...NO_STORE });
  }
  const { data: organization, error: organizationError } = await admin
    .from("organizations")
    .select("id, slug, execution_environment")
    .eq("slug", "rsbuild")
    .maybeSingle();
  if (organizationError || !organization) {
    return NextResponse.json({ error: "mother_organization_unavailable" }, { status: 502, ...NO_STORE });
  }
  const { data: membership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", organization.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError || !membership || !["owner", "admin"].includes(String(membership.role))) {
    return NextResponse.json({ error: "mother_governance_forbidden" }, { status: 403, ...NO_STORE });
  }

  const result = await runMotherDecisionFlow({ origin: "manual", userClient: supabase });
  return NextResponse.json(result, NO_STORE);
}
