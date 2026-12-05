import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHash, randomUUID } from "node:crypto";
import { MAX_IMPORT_FILE_BYTES, validateImportFile } from "@/lib/import-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "rsbuild-cycle-uploads";

type CycleFile = {
  file: File;
  type: "extrato" | "titulo_receber" | "titulo_pagar" | "outro";
  cycle: string; // YYYY_MM
};

function classifyFile(file: File): { type: CycleFile["type"]; cycle: string } {
  const name = file.name.toLowerCase();
  
  // Detectar ciclo pelo nome (ex.: NOV_2026, 2026_11, etc.)
  const monthYearMatch = name.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[_-]?\s*(\d{4})/i);
  const yearMonthMatch = name.match(/(\d{4})[_-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
  
  let cycle = "";
  if (monthYearMatch) {
    const monthMap: Record<string, string> = {
      jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
      jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
    };
    cycle = `${monthYearMatch[2]}_${monthMap[monthYearMatch[1].toLowerCase()]}`;
  } else if (yearMonthMatch) {
    const monthMap: Record<string, string> = {
      jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
      jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
    };
    cycle = `${yearMonthMatch[1]}_${monthMap[yearMonthMatch[2].toLowerCase()]}`;
  } else {
    // Fallback: mês/ano atual
    const now = new Date();
    cycle = `${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, "0")}`;
  }

  // Classificar por extensão e nome
  if (name.endsWith(".ofx")) {
    return { type: "extrato", cycle };
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    if (name.includes("receber") || name.includes("receb")) {
      return { type: "titulo_receber", cycle };
    }
    if (name.includes("pagar") || name.includes("pag")) {
      return { type: "titulo_pagar", cycle };
    }
    // XLSX genérico - assume receber por padrão
    return { type: "titulo_receber", cycle };
  }
  return { type: "outro", cycle };
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "invalid_multipart" }, { status: 400 }); }

  const organizationId = form.get("organizationId") as string;
  if (!organizationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400 });
  }

  const userClient = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!userClient.ok) return userClient.response;
  const { supabase, userId, userEmail } = userClient.ctx;

  const cycleParam = form.get("cycle") as string | null;
  const files = form.getAll("files") as File[];

  if (!files.length) {
    return NextResponse.json({ error: "no_files" }, { status: 400 });
  }

  // Classificar arquivos
  const classified: CycleFile[] = [];
  const errors: string[] = [];

  for (const file of files) {
    if (!file.size) {
      errors.push(`${file.name}: arquivo vazio`);
      continue;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      errors.push(`${file.name}: excede limite de ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)}MB`);
      continue;
    }
    
    const fileError = validateImportFile(file);
    if (fileError) {
      errors.push(`${file.name}: ${fileError}`);
      continue;
    }

    const { type, cycle: fileCycle } = classifyFile(file);
    if (type === "outro") {
      errors.push(`${file.name}: formato não suportado (use OFX, XLSX ou XLS)`);
      continue;
    }

    // Usar ciclo fornecido ou detectar do nome
    const finalCycle = cycleParam || fileCycle;
    if (!/^\d{4}_\d{2}$/.test(finalCycle)) {
      errors.push(`${file.name}: ciclo inválido (use formato YYYY_MM)`);
      continue;
    }

    classified.push({ file, type, cycle: finalCycle });
  }

  if (!classified.length) {
    return NextResponse.json({ error: "no_valid_files", errors }, { status: 400 });
  }

  // Upload para Supabase Storage
  const admin = createAdminClient();
  const uploaded: Array<{ path: string; type: string; fileName: string; cycle: string }> = [];
  const uploadErrors: string[] = [];

  for (const { file, type, cycle } of classified) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const fileHash = createHash("sha256").update(bytes).digest("hex");
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const storagePath = `${organizationId}/cycles/${cycle}/${type}/${randomUUID()}-${safeName}`;

    const { error: uploadError } = await admin.storage.from(BUCKET).upload(storagePath, new Blob([bytes], { type: file.type || "application/octet-stream" }), {
      contentType: file.type || "application/octet-stream",
      upsert: false
    });

    if (uploadError) {
      uploadErrors.push(`${file.name}: falha no upload (${uploadError.message})`);
      continue;
    }

    uploaded.push({
      path: storagePath,
      type,
      fileName: safeName,
      cycle
    });
  }

  // Registrar evento de auditoria
  await recordAuditEvent({
    organizationId,
    actorId: userId,
    actorEmail: userEmail ?? null,
    eventType: "cycle_upload.uploaded",
    entityType: "cycle_upload",
    metadata: {
      cycle: cycleParam || classified[0]?.cycle,
      fileCount: uploaded.length,
      errorCount: errors.length + uploadErrors.length,
      files: uploaded.map(u => ({ path: u.path, type: u.type, fileName: u.fileName }))
    }
  });

  return NextResponse.json({
    uploaded,
    errors: [...errors, ...uploadErrors],
    summary: {
      total: files.length,
      uploaded: uploaded.length,
      failed: errors.length + uploadErrors.length
    }
  }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const cycle = new URL(request.url).searchParams.get("cycle") ?? "";
  
  if (!organizationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400 });
  }

  const userClient = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], ["finance", "reconciliation"]);
  if (!userClient.ok) return userClient.response;
  const { supabase } = userClient.ctx;

  let query = supabase
    .from("source_artifacts")
    .select("id, storage_path, original_filename, file_sha256, file_size_bytes, created_at, import_batches(metadata)")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (cycle) {
    query = query.like("storage_path", `%/cycles/${cycle}/%`);
  }

  const { data, error } = await query.limit(100);

  if (error) {
    console.error(JSON.stringify({ event: "rsbuild_cycle_list_failed", organizationId, cycle, code: error.code }));
    return NextResponse.json({ error: "cycle_list_unavailable" }, { status: 502 });
  }

  const artifacts = (data ?? []).map((row: any) => ({
    id: row.id,
    storagePath: row.storage_path,
    fileName: row.original_filename,
    fileHash: row.file_sha256,
    fileSizeBytes: Number(row.file_size_bytes),
    createdAt: row.created_at,
    cycle: extractCycleFromPath(row.storage_path),
    type: extractTypeFromPath(row.storage_path)
  }));

  return NextResponse.json({ artifacts, count: artifacts.length }, {
    status: 200, headers: { "Cache-Control": "private, no-store" }
  });
}

function extractCycleFromPath(path: string): string {
  const match = path.match(/\/cycles\/(\d{4}_\d{2})\//);
  return match ? match[1] : "";
}

function extractTypeFromPath(path: string): string {
  const match = path.match(/\/cycles\/\d{4}_\d{2}\/(\w+)\//);
  return match ? match[1] : "";
}
