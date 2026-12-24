import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildJevGovernanceState,
  consultJevGovernance,
  evaluateJevGovernanceGate,
  parseJevGovernanceProposal,
  type DeterministicGovernanceSummary,
  type JevGovernanceGate
} from "../lib/rubi-execution/jev-governance";

const summary: DeterministicGovernanceSummary = {
  organizations: { total: 8, production: 4, qa: 3, sandbox: 1 },
  intelligenceAssignments: { active: 2, expiringWithin30Days: 0, expiredButActive: 0 },
  credentials: { expected: 2, verified: 1, missingOrUnverified: 1 },
  agentGrants: { active: 3, expiringWithin30Days: 1, expiredButActive: 0, withoutExpiry: 1 },
  proposals: { pending: 2, pendingOlderThan7Days: 1 },
  recentGovernanceAuditEvents7Days: 12
};

const validGate: JevGovernanceGate = {
  organizationSlug: "rsbuild",
  environment: "production",
  grant: {
    status: "active",
    accessMode: "contractual",
    entitledEnvironments: ["production"],
    capabilities: ["generate_executive_memo", "ler_acessos_auditoria"],
    expiresAt: "2027-03-23T00:00:00.000Z"
  },
  assignment: {
    status: "active",
    accessMode: "contractual",
    environments: ["production"],
    expiresAt: null
  },
  credentialVerified: true,
  now: new Date("2026-12-23T17:00:00.000Z")
};

test("JEV mãe: state leva só contagens, sem nome/ID/valor/PII", () => {
  const state = JSON.stringify(buildJevGovernanceState(summary));
  assert.equal(state.includes("governanca_agentes_resumo_deterministico"), true);
  assert.equal(/rsbuild|mundo|hub|cpf|cnpj|email|uuid|valor|R\$/i.test(state), false);
});

test("JEV mãe fail-closed: fora da mãe, sem grant, sem atribuição e sem credencial não chamam rede", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    throw new Error("rede");
  }) as typeof fetch;

  const cases: Array<[JevGovernanceGate, string]> = [
    [{ ...validGate, organizationSlug: "mundo_sabor" }, "jev_mother_only"],
    [{ ...validGate, environment: "qa" }, "jev_mother_only"],
    [{ ...validGate, grant: null }, "jev_sem_grant"],
    [
      {
        ...validGate,
        grant: { ...validGate.grant!, capabilities: ["generate_executive_memo"] }
      },
      "jev_sem_grant"
    ],
    [
      {
        ...validGate,
        grant: { ...validGate.grant!, expiresAt: "2026-12-23T16:59:59.000Z" }
      },
      "jev_sem_grant"
    ],
    [
      {
        ...validGate,
        grant: {
          ...validGate.grant!,
          capabilities: ["generate_executive_memo", "ler_acessos_auditoria", "build_batch_settlement"]
        }
      },
      "jev_sem_grant"
    ],
    [{ ...validGate, assignment: null }, "jev_sem_atribuicao"],
    [
      {
        ...validGate,
        assignment: { ...validGate.assignment!, accessMode: "internal" }
      },
      "jev_sem_atribuicao"
    ],
    [{ ...validGate, credentialVerified: false }, "jev_not_configured"]
  ];

  for (const [gate, reason] of cases) {
    assert.equal(evaluateJevGovernanceGate(gate), reason);
    const result = await consultJevGovernance({
      apiKey: "chave-teste",
      gate,
      summary,
      fetchImpl
    });
    assert.deepEqual(result, { ok: false, reason, model: "jev-1.14.0" });
  }

  const noKey = await consultJevGovernance({
    apiKey: null,
    gate: validGate,
    summary,
    fetchImpl
  });
  assert.deepEqual(noKey, { ok: false, reason: "jev_not_configured", model: "jev-1.14.0" });
  assert.equal(calls, 0);
});

test("JEV mãe propõe revisão, nunca executa; confiança baixa vira candidata e ação fora do contrato falha fechado", async () => {
  const okFetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    assert.equal(body.model, "jev-1.14.0");
    assert.deepEqual(Object.keys(body.questions.proxima_acao.criteria), [
      "revisar_concessoes",
      "revisar_propostas_pendentes",
      "completar_credenciais",
      "aguardar"
    ]);
    return new Response(JSON.stringify({
      answers: {
        proxima_acao: { choice: "completar_credenciais", confidence: 0.91 },
        risco_governanca: { noul: 0.35 },
        prioridade: { score: 2 }
      }
    }), { status: 200 });
  }) as typeof fetch;

  const result = await consultJevGovernance({
    apiKey: "chave-teste",
    gate: validGate,
    summary,
    fetchImpl: okFetch
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.proposal.action, "completar_credenciais");
    assert.equal(result.proposal.executes, false);
    assert.equal(result.proposal.requiresOperatorApproval, true);
  }

  const lowFetch = (async () => new Response(JSON.stringify({
    answers: { proxima_acao: { choice: "aguardar", confidence: 0.42 } }
  }), { status: 200 })) as typeof fetch;
  const low = await consultJevGovernance({
    apiKey: "test-key",
    gate: validGate,
    summary,
    fetchImpl: lowFetch
  });
  assert.equal(low.ok, true);
  if (low.ok) {
    assert.equal(low.proposal.action, "aguardar");
    assert.equal(low.proposal.confidence, 0.42);
    assert.equal(low.proposal.lowConfidence, true);
    assert.equal(low.proposal.executes, false);
  }

  assert.equal(
    parseJevGovernanceProposal({
      answers: { proxima_acao: { choice: "conceder_acesso", confidence: 1 } }
    }),
    null
  );
  assert.equal(
    parseJevGovernanceProposal({
      answers: {
        proxima_acao: { choice: "aguardar", confidence: 0.9 },
        risco_governanca: { noul: 2 }
      }
    }),
    null
  );
});

test("contrato local: migration estreita, rota da mãe auditada e UI sem execução", () => {
  const migration = readFileSync(
    "supabase/migrations/20270101000000_rubi_mother_governance_grant.sql",
    "utf8"
  );
  assert.match(migration, /generate_executive_memo/);
  assert.match(migration, /ler_acessos_auditoria/);
  assert.doesNotMatch(migration, /reconcile_bank_statement|build_batch_settlement|parse_whatsapp_order/);
  assert.match(migration, /array\['production'\]::text\[\]/);
  assert.match(migration, /'contractual'/);
  assert.match(migration, /200000/);
  assert.match(migration, /rubi\.mother\.grant\.configured/);

  const route = readFileSync("app/api/rubi/mother-jev-decision/route.ts", "utf8");
  assert.match(route, /is_platform_administrator/);
  assert.match(route, /\.eq\("slug", "rsbuild"\)/);
  assert.match(route, /consumeRateLimit/);
  assert.match(route, /runMotherDecisionFlow\(\{ origin: "manual"/);
  const flow = readFileSync("lib/mother-decision-flow.ts", "utf8");
  assert.match(flow, /record_rubi_tool_audit/);
  assert.match(flow, /evaluateJevGovernanceGate/);
  assert.match(flow, /create_rubi_mother_decision_proposal/);
  assert.match(flow, /create_rubi_mother_decision_proposal_system/);
  assert.doesNotMatch(route, /organizationId/);

  const qaRoute = readFileSync("app/api/rubi/jev-decision/route.ts", "utf8");
  assert.match(qaRoute, /consultJevAfterDeterministic/);

  const ui = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  assert.match(ui, /Central de Neurônios · Rubi Central/);
  assert.match(ui, /Consultar decisão/);
  assert.match(ui, /label: "Decisão"/);
  assert.match(ui, /label: "Conversa"/);
  assert.match(ui, /label: "Concessões"/);
  assert.match(ui, /label: "Propostas"/);
  assert.match(ui, /label: "Auditoria"/);
  assert.match(ui, /label: "Rubi Central"/);
  assert.match(ui, /label: "Workspaces"/);
  assert.match(ui, /label: "Memória"/);
  assert.match(ui, /honestMotion/);
  assert.match(ui, /Nada executado\./);
  assert.match(ui, /org\.slug === "rsbuild" && org\.environment === "production"/);
  assert.match(ui, /Jev \(decisor\)/);
});
