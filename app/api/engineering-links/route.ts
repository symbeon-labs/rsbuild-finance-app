import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LINK_TYPES = ["github", "drive", "notion", "figma", "confluence", "jira", "linear", "miro", "docs", "other"] as const;
type LinkType = typeof LINK_TYPES[number];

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

// GET /api/engineering-links?projectId=xxx
export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId");

  if (!projectId || !UUID.test(projectId)) {
    return NextResponse.json({ error: "invalid_project_id" }, { status: 400 });
  }

  const supabase = await createClient();
  const { user, membership, error, status } = await getUserAndMembership(supabase, projectId);
  if (error) return NextResponse.json({ error }, { status });

  const { data, error: fetchError } = await supabase
    .from("engineering_links")
    .select("*")
    .eq("project_id", projectId)
    .order("updated_at", { ascending: false });

  if (fetchError) {
    console.error(JSON.stringify({ event: "engineering_links_fetch_failed", projectId, code: fetchError.code }));
    return NextResponse.json({ error: "engineering_links_unavailable" }, { status: 502 });
  }

  return NextResponse.json({ links: data ?? [] });
}

// POST /api/engineering-links
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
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

  const { projectId, url, linkType, title, description, tags } = body;

  if (!projectId || !UUID.test(projectId)) {
    return NextResponse.json({ error: "invalid_project_id" }, { status: 400 });
  }

  if (!url || typeof url !== "string" || !url.startsWith("http")) {
    return NextResponse.json({ error: "invalid_url" }, { status: 400 });
  }

  if (!LINK_TYPES.includes(linkType)) {
    return NextResponse.json({ error: "invalid_link_type" }, { status: 400 });
  }

  if (!title || typeof title !== "string" || title.trim().length === 0) {
    return NextResponse.json({ error: "invalid_title" }, { status: 400 });
  }

  const { membership, error: membershipError, status: membershipStatus } = await getUserAndMembership(supabase, projectId);
  if (membershipError) return NextResponse.json({ error: membershipError }, { status: membershipStatus });

  if (membership.access_level !== "contributor") {
    return NextResponse.json({ error: "contributor_required" }, { status: 403 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "admin_client_unavailable" }, { status: 503 });
  }

  const { data, error: insertError } = await admin
    .from("engineering_links")
    .insert({
      project_id: projectId,
      managing_organization_id: membership.managing_organization_id,
      url: url.trim(),
      link_type: linkType,
      title: title.trim(),
      description: description?.trim() || "",
      tags: Array.isArray(tags) ? tags.filter((t: any) => typeof t === "string") : [],
      created_by: user.id
    })
    .select()
    .single();

  if (insertError) {
    console.error(JSON.stringify({ event: "engineering_link_insert_failed", projectId, code: insertError.code }));
    return NextResponse.json({ error: "engineering_link_insert_failed" }, { status: 500 });
  }

  return NextResponse.json({ link: data }, { status: 201 });
}
