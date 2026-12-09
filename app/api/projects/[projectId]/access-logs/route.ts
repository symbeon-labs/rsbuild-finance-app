import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { projectId } = await context.params;
  if (!UUID.test(projectId)) {
    return NextResponse.json({ error: "invalid_project_id" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const { data, error } = await supabase
    .from("collaboration_access_logs")
    .select(`
      id, resource_type, resource_id, action, metadata, created_at,
      user_id,
      auth.users(email)
    `)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error(JSON.stringify({ event: "rsbuild_access_logs_read_failed", projectId, code: error.code }));
    return NextResponse.json({ error: "access_logs_unavailable" }, { status: 502 });
  }

  const logs = (data ?? []).map((log: any) => ({
    id: log.id,
    userId: log.user_id,
    userEmail: log.auth?.users?.email ?? null,
    resourceType: log.resource_type,
    resourceId: log.resource_id,
    action: log.action,
    metadata: log.metadata,
    createdAt: log.created_at
  }));

  return NextResponse.json({ logs, count: logs.length }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
