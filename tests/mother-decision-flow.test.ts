import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { DeterministicGovernanceSummary, JevGovernanceProposal } from "../lib/rubi-execution/jev-governance";
import { buildMotherProposalDraft, canonicalJson, motherProposalNextStep } from "../lib/rubi-execution/mother-proposal";
import { redactMotherProposalSummary, sanitizeConversationSummary } from "../lib/rubi-execution/mother-conversation";
import { decideMotherWake, deterministicFingerprint, MOTHER_WAKE_CRON_UTC, nextMotherWakeAt } from "../lib/rubi-execution/mother-wake";
import { cronAuthFailure, guardCronRequest, isCronAuthorized } from "../lib/cron-auth";

const summary: DeterministicGovernanceSummary = {
  organizations: { total: 8, production: 4, qa: 3, sandbox: 1 },
  intelligenceAssignments: { active: 2, expiringWithin30Days: 0, expiredButActive: 0 },
  credentials: { expected: 2, verified: 2, missingOrUnverified: 0 },
  agentGrants: { active: 6, expiringWithin30Days: 0, expiredButActive: 0, withoutExpiry: 1 },
  proposals: { pending: 2, pendingOlderThan7Days: 0 },
  recentGovernanceAuditEvents7Days: 7
};

const candidate: JevGovernanceProposal = {
  action: "revisar_propostas_pendentes",
  confidence: 0.42,
  lowConfidence: true,
  governanceRisk: 0.64,
  priority: 1.86,
  requiresOperatorApproval: true,
  executes: false
};

test("proposta da mãe: dedupe estável por ação+fato, confiança variável não duplica", () => {
  const a = buildMotherProposalDraft({ candidate, deterministic: summary, now: new Date("2026-12-23T22:00:00Z") });
  const b = buildMotherProposalDraft({
    candidate: { ...candidate, confidence: 0.57, lowConfidence: false },
    deterministic: summary,
    now: new Date("2026-12-24T22:00:00Z")
  });
  assert.equal(a.idempotencyKey, b.idempotencyKey);
  assert.equal(a.inputFingerprint, b.inputFingerprint);
  assert.notEqual(a.payloadHash, b.payloadHash);
  assert.equal(a.capability, "generate_executive_memo");
  assert.deepEqual(a.approvalRoles, ["owner", "admin"]);
  assert.equal(a.payload.executes, false);
  assert.equal(a.payload.source, "decisao");
  assert.match(a.summary, /Confiança baixa \(42%\) — proposta de revisão criada para você decidir/);
  assert.match(a.summary, /Fato determinístico: 8 empresas/);
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
});

test("divergência do fato determinístico fica no resumo, sem inventar execução", () => {
  const draft = buildMotherProposalDraft({
    candidate: { ...candidate, action: "aguardar", confidence: 0.9, lowConfidence: false },
    deterministic: { ...summary, credentials: { expected: 2, verified: 1, missingOrUnverified: 1 } }
  });
  assert.equal(draft.deterministicAction, "completar_credenciais");
  assert.equal(draft.divergesFromDeterministic, true);
  assert.match(draft.summary, /passo óbvio seria completar credenciais/);
  assert.match(draft.summary, /Aprovar não executa ação externa/);
  assert.equal(motherProposalNextStep("revisar_propostas_pendentes"), "agents-proposals");
  assert.equal(motherProposalNextStep("revisar_concessoes"), "agents-grants");
  assert.equal(motherProposalNextStep("completar_credenciais"), "agents-configuration");
  assert.equal(motherProposalNextStep("aguardar"), "agents-brain");
});

test("Conversa redige só com contagens e cai no fallback sem bloquear", async () => {
  const fallback = "Resumo determinístico de fallback para a proposta de revisão da mãe.";
  let body = "";
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    body = String(init?.body ?? "");
    return new Response(JSON.stringify({
      choices: [{ message: { content: "Há propostas aguardando a sua decisão e a confiança está baixa, então revise com calma antes de aprovar. Aprovar não executa ação externa." } }],
      usage: { total_tokens: 42 }
    }), { status: 200 });
  }) as typeof fetch;
  const redacted = await redactMotherProposalSummary({
    spec: { provider: "groq", apiKey: "test", model: "test-model", supportsTools: false },
    candidate, deterministic: summary, fallback, fetchImpl
  });
  assert.equal(redacted.redactedByConversation, true);
  assert.doesNotMatch(body, /mundo|hub|rsbuild|@/i);

  const failed = await redactMotherProposalSummary({
    spec: { provider: "groq", apiKey: "test", model: "test-model", supportsTools: false },
    candidate, deterministic: summary, fallback,
    fetchImpl: (async () => { throw new Error("rede"); }) as typeof fetch
  });
  assert.deepEqual(failed, { summary: fallback, redactedByConversation: false });

  const wrongProvider = await redactMotherProposalSummary({
    spec: { provider: "gemini", apiKey: "test", model: "x", supportsTools: false },
    candidate, deterministic: summary, fallback,
    fetchImpl: (async () => { throw new Error("não deveria chamar"); }) as typeof fetch
  });
  assert.equal(wrongProvider.redactedByConversation, false);
  assert.equal(sanitizeConversationSummary("Resumo com Groq citado não pode passar para a tela da proposta."), null);
});

test("despertar: sem mudança não chama inteligências; mudança acionável acorda", () => {
  const fingerprint = deterministicFingerprint(summary);
  const noChange = decideMotherWake({
    summary,
    lastWake: { fingerprint, outcome: "proposal_created", proposalId: "p1", occurredAt: "2026-12-23T12:15:00Z" },
    hasPendingEquivalent: true
  });
  assert.equal(noChange.consultIntelligences, false);
  assert.equal(noChange.outcome, "no_change");

  const changed = decideMotherWake({
    summary: { ...summary, proposals: { pending: 3, pendingOlderThan7Days: 1 } },
    lastWake: { fingerprint, outcome: "proposal_created", proposalId: "p1", occurredAt: "2026-12-23T12:15:00Z" },
    hasPendingEquivalent: false
  });
  assert.equal(changed.consultIntelligences, true);

  const quiet: DeterministicGovernanceSummary = {
    ...summary,
    agentGrants: { active: 6, expiringWithin30Days: 0, expiredButActive: 0, withoutExpiry: 0 },
    proposals: { pending: 0, pendingOlderThan7Days: 0 }
  };
  const firstQuiet = decideMotherWake({ summary: quiet, lastWake: null, hasPendingEquivalent: false });
  assert.equal(firstQuiet.consultIntelligences, false);
  assert.equal(firstQuiet.outcome, "no_actionable_signal");

  assert.equal(nextMotherWakeAt(new Date("2026-12-23T11:00:00Z")).toISOString(), "2026-12-23T11:40:00.000Z");
  assert.equal(nextMotherWakeAt(new Date("2026-12-23T13:00:00Z")).toISOString(), "2026-12-24T11:40:00.000Z");
});

test("cron fail-closed e configuração diária válida", () => {
  assert.equal(isCronAuthorized("Bearer segredo", "segredo"), true);
  assert.equal(isCronAuthorized("Bearer outro", "segredo"), false);
  assert.equal(isCronAuthorized(null, "segredo"), false);
  assert.equal(isCronAuthorized("Bearer segredo", undefined), false);
  assert.equal(isCronAuthorized("Bearer segredo", ""), false);

  // Recusa nomeada: a próxima falha diz o motivo no log, sem segredo.
  assert.equal(cronAuthFailure("Bearer certo", "certo"), null);
  assert.equal(cronAuthFailure("Bearer certo", undefined), "cron_secret_missing");
  assert.equal(cronAuthFailure("Bearer certo", ""), "cron_secret_missing");
  assert.equal(cronAuthFailure(null, "certo"), "authorization_missing");
  assert.equal(cronAuthFailure("Bearer errado", "certo"), "cron_secret_mismatch");
  assert.equal(cronAuthFailure("Bearer cert", "certo"), "cron_secret_mismatch");

  const previousSecret = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal(
      guardCronRequest(new Request("https://example.invalid/api/cron/rubi-mother-wake"), "/api/cron/rubi-mother-wake"),
      "cron_secret_missing"
    );
    process.env.CRON_SECRET = "certo";
    assert.equal(
      guardCronRequest(new Request("https://example.invalid/api/cron/rubi-mother-wake", {
        headers: { authorization: "Bearer certo" }
      }), "/api/cron/rubi-mother-wake"),
      null
    );
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  }

  const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
  const wake = vercel.crons.find((c: { path: string }) => c.path === "/api/cron/rubi-mother-wake");
  assert.equal(wake.schedule, MOTHER_WAKE_CRON_UTC);

  const cron = readFileSync("app/api/cron/rubi-mother-wake/route.ts", "utf8");
  assert.match(cron, /guardCronRequest\(request, "\/api\/cron\/rubi-mother-wake"\)/);
  for (const route of ["rubi-whatsapp-daily-audit", "data-intake-cleanup"]) {
    const source = readFileSync(`app/api/cron/${route}/route.ts`, "utf8");
    assert.match(source, /guardCronRequest/);
  }
  const cronAuth = readFileSync("lib/cron-auth.ts", "utf8");
  assert.match(cronAuth, /cron_auth_rejected/);
  const logSegment = cronAuth.slice(cronAuth.indexOf("console.error"), cronAuth.indexOf("}));", cronAuth.indexOf("console.error")));
  assert.doesNotMatch(logSegment, /secret|authorization/i);
  assert.match(cron, /runMotherDecisionFlow\(\{ origin: "cron" \}\)/);
  const flow = readFileSync("lib/mother-decision-flow.ts", "utf8");
  assert.match(flow, /decideMotherWake/);
  assert.match(flow, /rubi\.mother\.wake/);
  assert.match(flow, /consultedIntelligences/);
});

test("UI: proposta abre, destaca e estado da mãe acordada é honesto", () => {
  const ui = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  assert.match(ui, /Abrir proposta/);
  assert.match(ui, /openProposal\(record\.id\)/);
  assert.match(ui, /highlightProposalId/);
  assert.match(ui, /Origem: Decisão/);
  assert.match(ui, /Rubi Central ativa/);
  assert.match(ui, /próxima revisão/);
  assert.match(ui, /Confiança baixa .* proposta de revisão .* para você decidir/);
  assert.doesNotMatch(ui, /Confiança baixa; nenhuma proposta foi criada/);
  assert.match(ui, /Nada foi executado — abrindo a seção alvo/);

  const migration = readFileSync("supabase/migrations/20270102000000_rubi_mother_decision_proposal.sql", "utf8");
  assert.match(migration, /requested_by[\s\S]*null/);
  assert.match(migration, /create_rubi_mother_decision_proposal_system/);
  assert.match(migration, /grant execute on function public\.create_rubi_mother_decision_proposal_system[\s\S]*to service_role/);
  assert.match(migration, /revoke all on function public\.create_rubi_mother_decision_proposal_system[\s\S]*authenticated/);
});

test("núcleo reutilizável por contexto, mas só a mãe habilitada nesta fatia", () => {
  const flow = readFileSync("lib/mother-decision-flow.ts", "utf8");
  assert.match(flow, /context\?: DecisionFlowContext/);
  assert.match(flow, /contexto_nao_habilitado/);
  assert.match(flow, /context\.organizationSlug/);
  const proposal = readFileSync("lib/rubi-execution/mother-proposal.ts", "utf8");
  assert.match(proposal, /filho_qa/);
  assert.match(proposal, /MOTHER_DECISION_CONTEXT/);
});
