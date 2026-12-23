import assert from "node:assert/strict";
import test from "node:test";
import {
  buildJevState,
  consultJevAfterDeterministic,
  parseJevProposal
} from "../lib/rubi-execution/jev-decisor";
import { consumptionRatio, deriveAgentBrainState } from "../lib/agent-brain";

const summary = {
  month: "2026-11",
  titlesConsidered: 100,
  movementsAvailable: 200,
  exact: 10,
  grouped: 2,
  partial: 1,
  ambiguous: 3,
  probable: 5,
  transfersSuggested: 1,
  transfersAmbiguous: 0,
  truncated: false
};

test("Jev: state leva só contagens, sem nome/documento/valor", () => {
  const state = JSON.stringify(buildJevState(summary));
  assert.equal(state.includes("2026-11"), true);
  assert.equal(/cpf|cnpj|contraparte|descricao|valor|R\$/i.test(state), false);
});

test("Jev fail-closed: produção, sem capability e sem chave não chamam rede", async () => {
  let calls = 0;
  const fetchImpl = (async () => { calls += 1; throw new Error("rede"); }) as typeof fetch;
  const base = { summary, fetchImpl };
  assert.equal((await consultJevAfterDeterministic({ ...base, apiKey: "k", environment: "production", capabilities: ["reconcile_bank_statement"] })).ok, false);
  assert.equal((await consultJevAfterDeterministic({ ...base, apiKey: "k", environment: "qa", capabilities: [] })).ok, false);
  const noKey = await consultJevAfterDeterministic({ ...base, apiKey: null, environment: "qa", capabilities: ["reconcile_bank_statement"] });
  assert.deepEqual(noKey, { ok: false, reason: "jev_not_configured", model: "jev-1.14.0" });
  assert.equal(calls, 0);
});

test("Jev propõe, nunca executa; confiança baixa não vira proposta", async () => {
  const okFetch = (async () => new Response(JSON.stringify({
    answers: {
      proxima_acao: { choice: "conferir_exatos", confidence: 0.9 },
      risco_dupla_baixa: { noul: 0.2 },
      prioridade: { score: 2 }
    }
  }), { status: 200 })) as typeof fetch;
  const result = await consultJevAfterDeterministic({
    apiKey: "chave-teste", environment: "qa",
    capabilities: ["reconcile_bank_statement"], summary, fetchImpl: okFetch
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.proposal.action, "conferir_exatos");
    assert.equal(result.proposal.executes, false);
    assert.equal(result.proposal.requiresOperatorApproval, true);
  }
  const lowFetch = (async () => new Response(JSON.stringify({
    answers: { proxima_acao: { choice: "revisar_ambiguos", confidence: 0.2 } }
  }), { status: 200 })) as typeof fetch;
  const low = await consultJevAfterDeterministic({
    apiKey: "chave-teste", environment: "qa",
    capabilities: ["reconcile_bank_statement"], summary, fetchImpl: lowFetch
  });
  assert.deepEqual(low, { ok: false, reason: "jev_low_confidence", model: "jev-1.14.0" });
  assert.equal(parseJevProposal({ answers: { proxima_acao: { choice: "baixar_tudo", confidence: 1 } } }), null);
});

test("cérebro: estado honesto para qualquer agente", () => {
  const grant = {
    agentId: "a", organizationId: "o", status: "active", capabilities: [],
    dailyTokenBudget: 200000, expiresAt: null, accessMode: "internal",
    entitledEnvironments: ["qa"]
  };
  const cred = { organizationId: "o", agentSlug: "rubi", provider: "groq", model: "m", status: "verified" };
  assert.equal(deriveAgentBrainState({ agentStatus: "active", grant, credential: cred }), "operando");
  assert.equal(deriveAgentBrainState({ agentStatus: "active", grant, credential: null }), "aguardando_chave");
  assert.equal(deriveAgentBrainState({ agentStatus: "active", grant: null, credential: cred }), "sem_concessao");
  assert.equal(deriveAgentBrainState({ agentStatus: "active", grant: { ...grant, expiresAt: "2020-01-01T00:00:00Z" }, credential: cred }), "grant_expirado");
  assert.equal(deriveAgentBrainState({ agentStatus: "suspended", grant, credential: cred }), "suspenso");
  assert.equal(consumptionRatio(100000, 200000), 0.5);
  assert.equal(consumptionRatio(10, null), null);
});
