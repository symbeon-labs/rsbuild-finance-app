import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildChildMemory,
  chainStages,
  childMemoryToCsv,
  childMemoryToJson,
  filterChildMemory,
  motherMemoryAggregate,
  sanitizeMemoryText
} from "../lib/child-memory";

const QA = "org-mundo-sabor-qa";
const PROD = "org-mundo-sabor-prod";
const OTHER = "org-hub-acai-prod";

function sources() {
  return {
    auditEvents: [
      { id: 1, organization_id: PROD, event_type: "rubi.tool.proposed", entity_type: "rubi_tool", occurred_at: "2026-12-23T10:00:00Z", metadata: { proposalId: "prop-1" } },
      { id: 2, organization_id: QA, event_type: "rubi.tool.proposed", entity_type: "rubi_tool", occurred_at: "2026-12-23T10:05:00Z", metadata: { proposalId: "prop-qa" } },
      { id: 3, organization_id: PROD, event_type: "rubi.tool.executed", entity_type: "rubi_tool", occurred_at: "2026-12-23T11:00:00Z", metadata: { proposalId: "prop-1" } }
    ],
    reconciliationDecisions: [
      { id: "rec-1", organization_id: PROD, financial_record_id: "mov-1", decision_type: "manual_match", justification: "Por que o motor relacionou: valor exato · janela de 1 dia(s)", created_at: "2026-12-23T09:00:00Z" },
      { id: "rec-qa", organization_id: QA, financial_record_id: "mov-qa", decision_type: "manual_match", justification: "memória de teste QA", created_at: "2026-12-23T09:30:00Z" }
    ],
    settlements: [
      { id: "set-1", organization_id: PROD, receivable_title_id: "tit-1", observation: "Baixa conciliada · valor exato", status: "confirmada", created_at: "2026-12-23T09:10:00Z" },
      { id: "set-2", organization_id: PROD, receivable_title_id: "tit-2", observation: null, status: "confirmada", created_at: "2026-12-23T09:20:00Z" }
    ],
    dreClassifications: [
      { id: "dre-1", organization_id: PROD, financial_record_id: "mov-1", account_code: "RECEITA_VENDAS", treatment: "pnl", confidence: 0.92, status: "suggested", reason: "Regra por histórico da contraparte", source: "rule", rule_version: "dre-rules-v1", reviewed_at: null, created_at: "2026-12-23T08:00:00Z", updated_at: "2026-12-23T08:00:00Z" }
    ],
    proposals: [
      { id: "prop-1", organization_id: PROD, title: "Montar lote de baixa", summary: "3 títulos exatos", payload: { confidence: 0.88, governanceRisk: 0.2, reasoning: "Valores exatos na janela" }, status: "approved", requested_at: "2026-12-23T10:00:00Z", capability: "build_batch_settlement", input_fingerprint: "fp-abc", payload_hash: "a".repeat(64) },
      { id: "prop-esc", organization_id: OTHER, title: "Divergência sem regra", summary: "segredo do cliente", payload: { source: "escalacao", reasoning: "detalhe cru" }, status: "pending", requested_at: "2026-12-23T12:00:00Z" }
    ],
    grants: [
      { id: "grant-1", organization_id: PROD, capabilities: ["reconcile_bank_statement"], status: "active", created_at: "2026-12-20T10:00:00Z" }
    ]
  };
}

test("isolamento org/ambiente: QA nunca vaza para o operacional nem outra empresa entra", () => {
  const prod = buildChildMemory(sources(), PROD).items;
  assert.ok(prod.length > 0);
  assert.ok(prod.every((i) => i.organizationId === PROD));
  assert.doesNotMatch(JSON.stringify(prod), /memória de teste QA|prop-qa|segredo do cliente/);
  const qa = buildChildMemory(sources(), QA).items;
  assert.ok(qa.every((i) => i.organizationId === QA));
  assert.match(JSON.stringify(qa), /memória de teste QA/);
});

test("elo fato→raciocínio→proposta→decisão→desfecho ligado por cadeia", () => {
  const items = buildChildMemory(sources(), PROD).items;
  const proposal = items.find((i) => i.proposalRef === "prop-1" && i.category === "proposta");
  assert.ok(proposal);
  assert.equal(proposal.confidence, 0.88);
  assert.equal(proposal.risk, 0.2);
  assert.equal(proposal.fingerprint, "fp-abc");
  assert.equal(proposal.operatorDecision, "Aprovada pelo operador (não executada)");
  assert.equal(proposal.outcome, "Aprovado ≠ executado");
  assert.deepEqual(chainStages(items, "prop-1"), ["fato", "raciocínio", "proposta", "decisão", "desfecho"]);
  const rec = items.find((i) => i.source === "reconciliation_decisions");
  assert.match(rec?.reasoning ?? "", /valor exato/);
  assert.ok(rec?.tags.includes("raciocinio"));
  const dre = items.find((i) => i.source === "dre_classifications");
  assert.equal(dre?.ruleVersion, "dre-rules-v1");
  assert.equal(dre?.confidence, 0.92);
});

test("filtros curtos e busca alcançam decisão com raciocínio", () => {
  const items = buildChildMemory(sources(), PROD).items;
  assert.ok(filterChildMemory(items, "raciocinio", "").length >= 3);
  assert.ok(filterChildMemory(items, "proposta", "").every((i) => i.tags.includes("proposta")));
  assert.equal(filterChildMemory(items, "todos", "dre-rules-v1").length, 1);
  assert.equal(filterChildMemory(items, "escalacao", "").length, 0);
});

test("mãe só agregado/escalação, sem detalhe cru do cliente", () => {
  const byOrg = {
    [PROD]: buildChildMemory(sources(), PROD).items,
    [OTHER]: buildChildMemory(sources(), OTHER).items
  };
  const aggregate = motherMemoryAggregate(byOrg);
  assert.equal(aggregate.escalations.length, 1);
  assert.equal(aggregate.escalations[0].pending, true);
  assert.doesNotMatch(JSON.stringify(aggregate), /segredo do cliente|detalhe cru|valor exato/);
  assert.ok(aggregate.totals.decisao > 0);
});

test("cliente sem provedor: texto sanitizado na memória e na exportação", () => {
  assert.equal(sanitizeMemoryText("decisão do Jev via Groq gpt-oss-120b"), "decisão do inteligência via inteligência inteligência");
  const dirty = buildChildMemory({
    proposals: [{ id: "p", organization_id: PROD, title: "Proposta Jev", summary: "Groq respondeu", payload: { reasoning: "jev-1.14.0 opinou" }, status: "pending", requested_at: "2026-12-23T10:00:00Z" }]
  }, PROD).items;
  const exported = childMemoryToJson({ organizationName: "Mundo do Sabor", environment: "production", filter: "todos", items: dirty })
    + childMemoryToCsv(dirty);
  assert.doesNotMatch(exported, /jev|groq|gpt-oss/i);
  assert.match(exported, /memoriaVivaDoFilho/);
  assert.match(childMemoryToCsv(dirty), /quando;categoria;titulo/);
});

test("estado honesto sem registros e janela truncada sinalizada", () => {
  assert.deepEqual(buildChildMemory({}, PROD), { items: [], truncated: false });
  const many = {
    auditEvents: Array.from({ length: 250 }, (_, i) => ({
      id: i, organization_id: PROD, event_type: "rubi.tool.read", entity_type: "rubi_tool",
      occurred_at: `2026-12-23T10:${String(i % 60).padStart(2, "0")}:00Z`, metadata: {}
    }))
  };
  const built = buildChildMemory(many, PROD);
  assert.equal(built.items.length, 200);
  assert.equal(built.truncated, true);
});

test("fontes são append-only/sem edição silenciosa e rota não seleciona detalhe financeiro cru", () => {
  const auditMigration = readFileSync("supabase/migrations/20261223000000_security_p0_p1.sql", "utf8");
  assert.match(auditMigration, /audit_events_append_only/);
  assert.match(auditMigration, /revoke insert, update, delete on public\.audit_events/);
  const recMigration = readFileSync("supabase/migrations/20261115130000_f01_operational_persistence.sql", "utf8");
  assert.match(recMigration, /operators append reconciliation decisions/);
  const route = readFileSync("app/api/agents/route.ts", "utf8");
  assert.match(route, /loadChildMemory/);
  assert.match(route, /is_platform_administrator/);
  const loader = route.slice(route.indexOf("async function loadChildMemory"));
  assert.doesNotMatch(loader, /counterpart_label|customer_name|amount_minor|document_number/);
  const view = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  assert.match(view, /Memória viva do workspace/);
  assert.match(view, /Exportar JSON/);
  assert.match(view, /Próximo gate: persistir a observação/);
});
