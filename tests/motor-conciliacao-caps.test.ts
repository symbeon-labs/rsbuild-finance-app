import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Cap silencioso nomeado na auditoria de regras: a rota de decisões pedia
// .limit(10000), mas o PostgREST corta em 1.000 — histórico acima disso
// sumia da mesa sem aviso. A leitura precisa paginar (readAllRows) com
// truncated honesto, e as evidências .in precisam ir em lotes.
const route = readFileSync("app/api/reconciliation-decisions/route.ts", "utf8");

test("histórico de decisões pagina sem cap silencioso", () => {
  assert.match(route, /readAllRows\(/);
  assert.match(route, /maxRows: 10000/);
  assert.doesNotMatch(route, /\.limit\(10000\)/);
  assert.match(route, /truncated: decisionsTruncated/);
});

test("evidências do histórico leem ids em lotes", () => {
  assert.match(route, /chunked\(erpIds/);
  assert.match(route, /chunked\(payableIds/);
  assert.match(route, /chunked\(receivableIds/);
});
