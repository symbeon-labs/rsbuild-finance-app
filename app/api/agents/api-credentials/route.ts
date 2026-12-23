import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import {
  deleteAgentApiCredential,
  listAgentApiCredentialSummaries,
  saveAgentApiCredential,
  type AgentProviderId
} from "@/lib/agent-api-credentials-store";
import { testProviderConnection, type FreeProviderId } from "@/lib/rubi-execution/providers";
import { JEV_AGENT_SLUG, JEV_MODEL, testJevConnection } from "@/lib/rubi-execution/jev-decisor";
import { credentialModelProviderMismatch } from "@/lib/agent-credential-form";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS: AgentProviderId[] = ["groq", "gemini", "openrouter", "jev"];
const SUPPORTS_TOOLS: Record<FreeProviderId, boolean> = { groq: true, gemini: true, openrouter: false };

/**
 * Configuração da API do agente — painel de governança RSBUILD.
 * Somente administrador da plataforma; o workspace do cliente nunca vê isto.
 */
async function authorize(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { user: null, error: "origin_forbidden" as const, status: 403 };
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { user: null, error: "unauthenticated" as const, status: 401 };
  if (!consumeRateLimit(`${user.id}:/api/agents/api-credentials`, 20)) {
    return { user: null, error: "rate_limited" as const, status: 429 };
  }
  const { data: isPlatformAdministrator, error: adminError } =
    await supabase.rpc("is_platform_administrator");
  if (adminError || isPlatformAdministrator !== true) {
    return { user: null, error: "agents_forbidden" as const, status: 403 };
  }
  return { user, error: null, status: 200 };
}

export async function GET(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const credentials = await listAgentApiCredentialSummaries();
    return NextResponse.json({ credentials }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "agent_api_credentials_unavailable" }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status });

  const body = await request.json().catch(() => null) as {
    organizationId?: unknown;
    provider?: unknown;
    model?: unknown;
    apiKey?: unknown;
  } | null;
  const organizationId = String(body?.organizationId ?? "");
  const provider = String(body?.provider ?? "") as AgentProviderId;
  const model = String(body?.model ?? "").trim() || (provider === "jev" ? JEV_MODEL : "");
  const apiKey = String(body?.apiKey ?? "").trim();
  const invalidDetail = !UUID.test(organizationId)
    ? "invalid_organization"
    : !PROVIDERS.includes(provider)
      ? "invalid_provider"
      : !model || model.length > 120
        ? "invalid_model"
        : apiKey.length < 10 || apiKey.length > 500
          ? "invalid_api_key"
          : null;
  if (invalidDetail) {
    return NextResponse.json(
      { error: "invalid_credential_payload", detail: invalidDetail },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const modelMismatch = credentialModelProviderMismatch(provider, model);
  if (modelMismatch) {
    return NextResponse.json(
      {
        error: "invalid_credential_payload",
        detail: "model_provider_mismatch",
        expectedModel: modelMismatch.expectedModel,
        receivedModel: modelMismatch.receivedModel
      },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const test = provider === "jev"
    ? await testJevConnection(apiKey)
    : await testProviderConnection({
        provider,
        apiKey,
        model,
        supportsTools: SUPPORTS_TOOLS[provider]
      });

  try {
    const credential = await saveAgentApiCredential({
      organizationId,
      // Jev é decisor: slug próprio, não substitui a chave de conversa da Rubi.
      agentSlug: provider === "jev" ? JEV_AGENT_SLUG : "rubi",
      provider,
      model,
      apiKey,
      status: test.ok ? "verified" : "error",
      lastError: test.ok ? null : test.error ?? "teste_falhou",
      updatedBy: access.user.id
    });
    return NextResponse.json(
      test.ok
        ? { credential, verified: true }
        : {
            credential,
            verified: false,
            error: "credential_test_failed",
            detail: test.error ?? "teste_falhou"
          },
      { status: test.ok ? 200 : 422, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "agent_api_credentials_save_failed" }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status });
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const agentSlug = new URL(request.url).searchParams.get("agentSlug") === JEV_AGENT_SLUG ? JEV_AGENT_SLUG : "rubi";
  if (!UUID.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400 });
  }
  try {
    await deleteAgentApiCredential(organizationId, agentSlug);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "agent_api_credentials_delete_failed" }, { status: 502 });
  }
}
