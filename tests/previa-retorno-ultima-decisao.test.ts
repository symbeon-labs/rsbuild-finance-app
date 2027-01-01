import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activeReturnDecisions } from "../lib/omie/return-spreadsheet";

type Decision = {
  id: string;
  financial_record_id: string;
  decision_type: string;
  decision_sequence: number;
  created_at: string;
  receivable_title_id?: string;
};

const decision = (
  id: string,
  movement: string,
  type: string,
  sequence: number,
  title?: string
): Decision => ({
  id,
  financial_record_id: movement,
  decision_type: type,
  decision_sequence: sequence,
  created_at: `2026-12-31T00:00:${String(sequence % 60).padStart(2, "0")}Z`,
  receivable_title_id: title,
});

test("prévia do retorno: unmatch posterior descarta a conferência anterior", () => {
  const active = activeReturnDecisions([
    decision("match-a", "mov-a", "manual_match", 1, "titulo-a"),
    decision("unmatch-a", "mov-a", "unmatch", 4),
    decision("match-c", "mov-c", "erp_match", 3, "titulo-c"),
  ]);
  assert.deepEqual(active.map((row) => row.id), ["match-c"]);
});

test("prévia do retorno: rematch substitui o match anterior, conta uma vez", () => {
  const active = activeReturnDecisions([
    decision("match-antigo", "mov-b", "manual_match", 2, "titulo-errado"),
    decision("match-novo", "mov-b", "manual_match", 5, "titulo-certo"),
  ]);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, "match-novo");
  assert.equal(active[0].receivable_title_id, "titulo-certo");
});

test("prévia do retorno: 800 decisões históricas, 417 vigentes", () => {
  // 417 movimentos vigentes; 383 deles têm um match anterior substituído
  // por rematch: 417 + 383 = 800 linhas históricas de match.
  const history: Decision[] = [];
  for (let i = 0; i < 417; i += 1) {
    if (i < 383) {
      history.push(decision(`antiga-${i}`, `mov-${i}`, "manual_match", i + 1, `velho-${i}`));
    }
    history.push(decision(`vigente-${i}`, `mov-${i}`, "erp_match", 1000 + i, `novo-${i}`));
  }
  assert.equal(history.length, 800);
  const active = activeReturnDecisions(history);
  assert.equal(active.length, 417);
  assert.ok(active.every((row) => row.id.startsWith("vigente-")));
});

test("prévia do retorno: rota lê unmatch e reduz à última decisão por movimento", () => {
  const route = readFileSync(
    "app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /activeReturnDecisions\(decisionHistory\)/);
  assert.doesNotMatch(
    route, /\.in\("decision_type", \["manual_match", "erp_match"\]\)/,
    "filtrar só matches na consulta esconde o unmatch que desfaz a conferência");
  assert.match(route, /\.order\("decision_sequence", \{ ascending: false \}\)/);
});
