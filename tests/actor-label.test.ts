import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatActorLabel, actorLabelFromRaw } from "../lib/actor-label";

const UUID = "7378d4ff-97ea-431c-8d78-1e5af14cb946";

test("ator: nome real + papel, nunca UUID visível", () => {
  assert.equal(formatActorLabel({ name: "JX", role: "owner" }), "JX · proprietário");
  assert.equal(formatActorLabel({ name: "Ana Operadora", customTitle: "Financeiro" }), "Ana Operadora · Financeiro");
  assert.equal(formatActorLabel({ email: "ana@empresa.com", role: "operator" }), "ana@empresa.com · operador");
});

test("ator: fallback honesto sem inventar", () => {
  assert.equal(formatActorLabel({}), "ator não identificado");
  assert.equal(formatActorLabel({ name: UUID }), "ator não identificado");
  assert.equal(actorLabelFromRaw(UUID), "ator não identificado");
  assert.equal(actorLabelFromRaw(null), "ator não identificado");
  assert.equal(actorLabelFromRaw("sistema"), "Sistema");
});

test("ator: superfícies usam rótulo resolvido, UUID só em detalhe recolhido", () => {
  const view = readFileSync("app/components/finance/conciliacao-view.tsx", "utf8");
  assert.match(view, /decision\.actorLabel/);
  assert.match(view, /<details>/);
  assert.doesNotMatch(view, /<td>\{decision\.actorId/);
  const use = readFileSync("app/components/finance/conciliacao/use-conciliacao.ts", "utf8");
  assert.match(use, /matchAuthor: decision\.actorLabel/);
  const route = readFileSync("app/api/reconciliation-decisions/route.ts", "utf8");
  assert.match(route, /resolveActors/);
  assert.match(route, /actorLabel:/);
  const audit = readFileSync("app/api/audit-events/route.ts", "utf8");
  assert.match(audit, /resolveActors/);
  const control = readFileSync("lib/controllership.ts", "utf8");
  assert.match(control, /actorLabelFromRaw\(m\.statementRecord\.matchAuthor\)/);
});
