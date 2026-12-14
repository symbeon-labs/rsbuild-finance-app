import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LINK_TYPES = ["github", "drive", "notion", "figma", "confluence", "jira", "linear", "miro", "docs", "other"] as const;

async function getUserAndMembership(supabase: any, projectId: string) {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "unauthenticated", status: 401 };

  const { data: membership, error: membershipError } = await supabase
    .from("project_memberships")
    .select("access_level, managing_organization_id")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) return { error: "membership_lookup_failed", status: 502 };
  if (!membership) return { error: "project_membership_required", status: 403 };

  return { user, membership };
}

// PATCH /api/engineering-links/[linkId]
export async function PATCH(request: Request, { params }: { params: Promise<{ linkId: string }> }) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { linkId } = await params;
  if (!UUID.test(linkId)) {
    return NextResponse.json({ error: "invalid_link_id" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const { url, linkType, title, description, tags } = body;

  // Buscar o link para obter project_id
  const { data: link, error: linkError } = await supabase
    .from("engineering_links")
    .select("project_id")
    .eq("id", linkId)
    .single();

  if (linkError || !link) {
    return NextResponse.json({ error: "link_not_found" }, { status: 404 });
  }

  const { membership, error: membershipError, status: membershipStatus } = await getUserAndMembership(supabase, link.project_id);
  if (membershipError) return NextResponse.json({ error: membershipError }, { status: membershipStatus });

  if (membership.access_level !== "contributor") {
    return NextResponse.json({ error: "contributor_required" }, { status: 403 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "admin_client_unavailable" }, { status: 503 });
  }

  const updateData: any = { updated_at: new Date().toISOString() };
  if (url !== undefined) {
    if (typeof url !== "string" || !url.startsWith("http")) {
      return NextResponse.json({ error: "invalid_url" }, { status: 400 });
    }
    updateData.url = url.trim();
  }
  if (linkType !== undefined) {
    if (!LINK_TYPES.includes(linkType)) {
      return NextResponse.json({ error: "invalid_link_type" }, { status: 400 });
    }
    updateData.link_type = linkType;
  }
  if (title !== undefined) {
    if (typeof title !== "string" || title.trim().length === 0) {
      return NextResponse.json({ error: "invalid_title" }, { status: 400 });
    }
    updateData.title = title.trim();
  }
  if (description !== undefined) {
    updateData.description = description?.trim() || "";
  }
  if (tags !== undefined) {
    updateData.tags = Array.isArray(tags) ? tags.filter((t: any) => typeof t === "string") : [];
  }

  const { data, error: updateError } = await admin
    .from("engineering_links")
    .update(updateData)
    .eq("id", linkId)
    .select()
    .single();

  if (updateError) {
    console.error(JSON.stringify({ event: "engineering_link_update_failed", linkId, code: updateError.code }));
    return NextResponse.json({ error: "engineering_link_update_failed" }, { status: 500 });
  }

  return NextResponse.json({ link: data });
}

// DELETE /api/engineering-links/[linkId]
export async function DELETE(request: Request, { params }: { params: Promise<{ linkId: string }> }) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { linkId } = await params;
  if (!UUID.test(linkId)) {
    return NextResponse.json({ error: "invalid_link_id" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  // Buscar o link para obter project_id
  const { data: link, error: linkError } = await supabase
    .from("engineering_links")
    .select("project_id")
    .eq("id", linkId)
    .single();

  if (linkError || !link) {
    return NextResponse.json({ error: "link_not_found" }, { status: 404 });
  }

  const { membership, error: membershipError, status: membershipStatus } = await getUserAndMembership(supabase, link.project_id);
  if (membershipError) return NextResponse.json({ error: membershipError }, { status: membershipStatus });

  // Contributors podem deletar, ou owners/admins da org gerenciadora
  const isContributor = membership.access_level === "contributor";
  const { data: orgAdmin } = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", membership.managing_organization_id)
    .eq("user_id", user.id)
    .in("role", ["owner", "admin"])
    .maybeSingle();

  if (!isContributor && !orgAdmin) {
    return NextResponse.json({ error: "delete_forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "admin_client_unavailable" }, { status: 503 });
  }

  const { error: deleteError } = await admin
    .from("engineering_links")
    .delete()
    .eq("id", linkId);

  if (deleteError) {
    console.error(JSON.stringify({ event: "engineering_link_delete_failed", linkId, code: deleteError.code }));
    return NextResponse.json({ error: "engineering_link_delete_failed" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
