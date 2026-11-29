import { NextResponse } from "next/server";
import { saveErpExportConfig, setDefaultErpExportConfig, deleteErpExportConfig } from "@/lib/erp-export-config";
import { requireOrgContext } from "@/lib/api/org-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "finance");
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.ctx.supabase
    .from("erp_export_configs")
    .select("id, organization_id, erp_format, field_mapping, custom_columns, is_default, created_at, updated_at")
    .eq("organization_id", organizationId)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("Error loading ERP export config:", { organizationId, code: error.code });
    return NextResponse.json({ error: "erp_export_config_unavailable" }, { status: 502 });
  }

  return NextResponse.json(
    { config: (data ?? []).find((item) => item.is_default) ?? data?.[0] ?? null },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { organization_id, erp_format, field_mapping, custom_columns, is_default } = body;
    if (!organization_id || !erp_format) {
      return NextResponse.json({ error: "organization_id and erp_format are required" }, { status: 400 });
    }
    const guard = await requireOrgContext(request, organization_id, ["owner", "admin"], "finance");
    if (!guard.ok) return guard.response;
    const config = await saveErpExportConfig({ organization_id, erp_format, field_mapping, custom_columns, is_default });
    if (!config) return NextResponse.json({ error: "Failed to save config" }, { status: 500 });
    return NextResponse.json({ config });
  } catch (error) {
    console.error("Error saving ERP export config:", error);
    return NextResponse.json({ error: "Failed to save config" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const { configId, organizationId } = body;
    if (!configId || !organizationId) return NextResponse.json({ error: "configId and organizationId are required" }, { status: 400 });
    const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "finance");
    if (!guard.ok) return guard.response;
    const { data: config, error } = await guard.ctx.supabase
      .from("erp_export_configs").select("id").eq("id", configId).eq("organization_id", organizationId).maybeSingle();
    if (error || !config) return NextResponse.json({ error: "config_not_found" }, { status: 404 });
    const { error: updateError } = await guard.ctx.supabase
      .from("erp_export_configs").update({ is_default: true, updated_at: new Date().toISOString() })
      .eq("id", configId).eq("organization_id", organizationId);
    if (updateError) return NextResponse.json({ error: "Failed to set default config" }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error setting default ERP export config:", error);
    return NextResponse.json({ error: "Failed to set default config" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const configId = searchParams.get("configId");
    const organizationId = searchParams.get("organizationId") ?? "";
    if (!configId) return NextResponse.json({ error: "configId is required" }, { status: 400 });
    const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "finance");
    if (!guard.ok) return guard.response;
    const { error } = await guard.ctx.supabase.from("erp_export_configs").delete()
      .eq("id", configId).eq("organization_id", organizationId);
    if (error) return NextResponse.json({ error: "Failed to delete config" }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting ERP export config:", error);
    return NextResponse.json({ error: "Failed to delete config" }, { status: 500 });
  }
}
