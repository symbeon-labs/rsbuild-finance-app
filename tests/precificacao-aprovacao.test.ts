import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  approvalTier,
  marginScenarios,
  marginSignalLabel,
  proposalActionAllowed,
  validateProposalInput,
} from "../lib/pricing/price-approval";

test("cenários de margem por base; base ausente não inventa margem", () => {
  const scenarios = marginScenarios(10000, { costCmcMinor: 6000, lastPurchaseMinor: 9000 });
  assert.deepEqual(scenarios.map((s) => s.marginPct), [40, 10, 10]);
  assert.equal(scenarios[2].basis, "conservative");
  assert.equal(scenarios[2].costMinor, 9000);

  const semUltima = marginScenarios(10000, { costCmcMinor: 6000, lastPurchaseMinor: null });
  assert.equal(semUltima[1].marginPct, null);
  assert.equal(semUltima[1].signal, "sem custo");
  assert.equal(semUltima[2].marginPct, 40);

  const semCusto = marginScenarios(10000, { costCmcMinor: null, lastPurchaseMinor: null });
  assert.ok(semCusto.every((s) => s.marginPct === null && s.signal === "sem custo"));
});

test("sinal segue a base conservadora e nomeia a última compra", () => {
  assert.equal(marginSignalLabel(10000, { costCmcMinor: 6000, lastPurchaseMinor: 11000 }), "abaixo da últ. compra");
  assert.equal(marginSignalLabel(10000, { costCmcMinor: 6000, lastPurchaseMinor: 9000 }), "margem baixa (últ. compra)");
  assert.equal(marginSignalLabel(10000, { costCmcMinor: 6000, lastPurchaseMinor: null }), "ok");
  assert.equal(marginSignalLabel(10000, { costCmcMinor: null, lastPurchaseMinor: null }), "sem custo");
});

test("alçada: admin no rotineiro, owner em margem baixa/variação grande/sem custo", () => {
  assert.equal(approvalTier(10000, 10500, { costCmcMinor: 6000, lastPurchaseMinor: null }).requiredRole, "admin");
  assert.equal(approvalTier(10000, 10500, { costCmcMinor: 9000, lastPurchaseMinor: null }).requiredRole, "owner");
  assert.equal(approvalTier(10000, 12000, { costCmcMinor: 6000, lastPurchaseMinor: null }).requiredRole, "owner");
  const semCusto = approvalTier(10000, 10500, { costCmcMinor: null, lastPurchaseMinor: null });
  assert.equal(semCusto.requiredRole, "owner");
  assert.ok(semCusto.reasons.some((r) => r.includes("sem custo")));
});

test("segregação e estados: proponente não decide; aprovado ≠ executado", () => {
  const pending = { status: "pending" as const, proposedBy: "u1", requiredRole: "admin" as const };
  assert.equal(proposalActionAllowed("approve", pending, { userId: "u1", role: "owner" }).allowed, false);
  assert.equal(proposalActionAllowed("approve", pending, { userId: "u2", role: "operator" }).allowed, false);
  assert.equal(proposalActionAllowed("approve", pending, { userId: "u2", role: "admin" }).allowed, true);
  assert.equal(proposalActionAllowed("execute", pending, { userId: "u2", role: "admin" }).allowed, false);
  const approved = { ...pending, status: "approved" as const };
  assert.equal(proposalActionAllowed("execute", approved, { userId: "u2", role: "admin" }).allowed, true);
  assert.equal(proposalActionAllowed("approve", approved, { userId: "u2", role: "admin" }).allowed, false);
  assert.equal(proposalActionAllowed("cancel", pending, { userId: "u1", role: "operator" }).allowed, true);
  assert.equal(proposalActionAllowed("cancel", pending, { userId: "u2", role: "admin" }).allowed, false);
});

test("validação: preço igual/zero e motivo vazio não entram", () => {
  assert.equal(validateProposalInput({ currentMinor: 100, proposedMinor: 100, reason: "x" }).ok, false);
  assert.equal(validateProposalInput({ currentMinor: 100, proposedMinor: 0, reason: "x" }).ok, false);
  assert.equal(validateProposalInput({ currentMinor: 100, proposedMinor: 110, reason: " " }).ok, false);
  assert.equal(validateProposalInput({ currentMinor: 100, proposedMinor: 110, reason: "custo subiu" }).ok, true);
});

test("rotas e migration: sem escrita no Omie, RLS sem escrita direta, auditoria nomeada", () => {
  const create = readFileSync("app/api/pricing/proposals/route.ts", "utf8");
  const decide = readFileSync("app/api/pricing/proposals/[id]/route.ts", "utf8");
  const migration = readFileSync(
    "supabase/migrations/20270119000000_precificacao_aprovacao_preco.sql", "utf8");
  for (const source of [create, decide]) {
    assert.ok(!/executeOmieCall|AlterarProduto|IncluirProduto|UpsertProduto/i.test(source),
      "rota de aprovação não pode chamar escrita no Omie");
    assert.ok(source.includes("recordAuditEvent"), "decisão/proposta precisa de auditoria");
    assert.ok(source.includes("omieWrite: false"));
  }
  assert.ok(decide.includes('.eq("status", String(proposal.status))'),
    "transição precisa ser condicional ao status (corrida de decisão)");
  assert.ok(migration.includes("enable row level security"));
  assert.ok(!/for (insert|update|delete) to authenticated/.test(migration),
    "escrita direta autenticada furaria alçada/segregação");
  assert.ok(migration.includes("where status = 'pending'"),
    "uma pendente por produto × tabela");
});
