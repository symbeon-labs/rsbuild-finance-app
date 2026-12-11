import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import {
  buildLocalRubiAssistReply,
  canAccessRubiAdvancedChannel,
  formatEnabledModulesList,
  getRubiSectionMeta,
  isHoldingWorkspace,
  resolveContextualSkills,
  resolveEnabledModules,
  type RubiSkill,
  type RubiWorkspaceContext
} from "@/lib/rubi-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FreeProvider = "gemini" | "groq" | "openrouter";

interface ProviderSpec {
  provider: FreeProvider;
  apiKey: string;
  model: string;
}

function resolveFreeLlmProvider(): ProviderSpec | null {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      provider: "gemini",
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash"
    };
  }
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return {
      provider: "groq",
      apiKey: groqKey,
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile"
    };
  }
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    return {
      provider: "openrouter",
      apiKey: openRouterKey,
      model: process.env.OPENROUTER_MODEL?.trim() || "meta-llama/llama-3.3-70b-instruct:free"
    };
  }
  return null;
}

function buildSystemInstruction(context: RubiWorkspaceContext, skills: RubiSkill[]): string {
  const meta = getRubiSectionMeta(context.currentSection);
  const company = context.companyName?.trim() || (isHoldingWorkspace(context) ? "RSBUILD Holding" : "Workspace Operacional");
  const modulesSummary = isHoldingWorkspace(context)
    ? "Holding · Projetos, Governança de IAs (JEV), Identidades, Auditoria, Sandbox"
    : formatEnabledModulesList(resolveEnabledModules(context));
  const skillList = skills
    .slice(0, 6)
    .map((s) => `- ${s.title} (${s.statusLabel}): ${s.subtitle}`)
    .join("\n");

  return [
    "Você é a Rubi, assistente contextual operacional da plataforma RSBUILD OS.",
    `Organização ativa: ${company} (slug: ${context.organizationSlug || "indefinido"}).`,
    `Tela atual: ${meta.title} (${meta.domain}) — ${meta.brief}`,
    `Módulos habilitados: ${modulesSummary}.`,
    context.userRole ? `Papel do usuário: ${context.userRole}.` : "",
    "Regras estritas:",
    "1. Responda em português do Brasil de forma objetiva, prática e alinhada apenas aos módulos realmente habilitados.",
    "2. Nunca invente valores financeiros, saldos, extratos ou registros não exibidos na tela.",
    "3. Quando envolver regras de decisão automatizada ou conciliação assistida, alinhe a resposta à arquitetura do motor JEV e às skills abaixo.",
    "Skills disponíveis neste contexto:",
    skillList
  ]
    .filter(Boolean)
    .join("\n");
}

async function queryFreeLlm(
  spec: ProviderSpec,
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    if (spec.provider === "gemini") {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": spec.apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.35, maxOutputTokens: 480 }
        }),
        signal: controller.signal
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
      return text || null;
    }

    const endpoint =
      spec.provider === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://openrouter.ai/api/v1/chat/completions";

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${spec.apiKey}`
      },
      body: JSON.stringify({
        model: spec.model,
        temperature: 0.35,
        max_tokens: 480,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function authorizeRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { user: null, error: "origin_forbidden" as const };
  }
  const client = await createClient();
  const {
    data: { user },
    error
  } = await client.auth.getUser();
  if (error || !user) {
    return { user: null, error: "unauthenticated" as const };
  }
  if (!canAccessRubiAdvancedChannel(user.email)) {
    return { user: null, error: "rubi_channel_restricted" as const };
  }
  if (!consumeRateLimit(`${user.id}:/api/rubi/assist`, 30)) {
    return { user: null, error: "rate_limited" as const };
  }
  return { user, error: null };
}

export async function GET(request: Request) {
  const access = await authorizeRequest(request);
  if (access.error || !access.user) {
    const status = access.error === "unauthenticated" ? 401 : access.error === "rate_limited" ? 429 : 403;
    return NextResponse.json({ error: access.error }, { status });
  }

  const provider = resolveFreeLlmProvider();
  return NextResponse.json(
    {
      ok: true,
      freeLlmConnected: provider !== null,
      configuredProvider: provider?.provider ?? null,
      configuredModel: provider?.model ?? null,
      jevReady: true,
      supportedProviders: ["gemini", "groq", "openrouter"]
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: Request) {
  const access = await authorizeRequest(request);
  if (access.error || !access.user) {
    const status = access.error === "unauthenticated" ? 401 : access.error === "rate_limited" ? 429 : 403;
    return NextResponse.json({ error: access.error }, { status });
  }

  const body = (await request.json().catch(() => null)) as {
    prompt?: unknown;
    context?: RubiWorkspaceContext;
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const prompt = String(body.prompt ?? "").trim();
  if (!prompt || prompt.length > 1200) {
    return NextResponse.json({ error: "invalid_prompt" }, { status: 400 });
  }

  const context: RubiWorkspaceContext =
    body.context && typeof body.context === "object" ? body.context : {};
  const skills = resolveContextualSkills(context);
  const localFallback = buildLocalRubiAssistReply(prompt, context);

  // Match data can include bank descriptions and document identifiers. Keep this
  // response grounded locally instead of forwarding selected financial data to an LLM provider.
  if (context.selectedReconciliation) {
    return NextResponse.json({
      ok: true,
      mode: "local_context",
      provider: "rubi-local",
      model: null,
      reply: localFallback.reply,
      suggestedSection: localFallback.suggestedSection,
      matchedSkill: localFallback.matchedSkill ?? null,
      activeSkills: skills.slice(0, 6),
      jevReady: true
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const providerSpec = resolveFreeLlmProvider();

  if (providerSpec) {
    const llmReply = await queryFreeLlm(
      providerSpec,
      buildSystemInstruction(context, skills),
      prompt
    );
    if (llmReply) {
      return NextResponse.json(
        {
          ok: true,
          mode: "llm",
          provider: providerSpec.provider,
          model: providerSpec.model,
          reply: llmReply,
          suggestedSection: localFallback.suggestedSection,
          activeSkills: skills.slice(0, 6),
          jevReady: true
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }
  }

  return NextResponse.json(
    {
      ok: true,
      mode: localFallback.mode,
      provider: "rubi-local",
      model: null,
      reply: localFallback.reply,
      suggestedSection: localFallback.suggestedSection,
      matchedSkill: localFallback.matchedSkill ?? null,
      activeSkills: skills.slice(0, 6),
      jevReady: true
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
