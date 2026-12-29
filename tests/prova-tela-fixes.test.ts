import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { formatCurrency, formatDate } from "../lib/finance.js";
import { sanitizeTorreStats, torreGauges, torreRubiLine, type TorreOpsStats } from "../lib/torre-rubi.js";
import { selectionScopeText } from "../lib/batch-reconciliation-selection.js";
import { mergeTransparencyLines, transparencyLineFromAudit, transparencyLineFromProposal } from "../lib/rubi-transparency.js";

test("Torre: leitura parcial nunca vira undefined nem NaN", () => {
  const partial = { pendingReviewCount: undefined, periodBalance: Number.NaN, readyToSettleAmount: undefined } as unknown as TorreOpsStats;
  const clean = sanitizeTorreStats(partial);
  assert.equal(clean.pendingReviewCount, 0);
  assert.equal(clean.periodBalance, 0);
  const text = [torreRubiLine(partial, false), ...torreGauges(partial).flatMap((g) => [g.value, g.hint])].join(" ");
  assert.doesNotMatch(text, /undefined|NaN/);
  assert.equal(formatCurrency(Number.NaN), "—");
  assert.equal(formatDate(""), "—");
});

test("ação imediata não contradiz pendentes da fonte única", () => {
  const tab = readFileSync("app/components/executive/torre-controle/tab-estrategia.tsx", "utf8");
  assert.match(tab, /pendente\(s\) para revisar/);
  assert.match(tab, /título\(s\) em aberto no registro/);
  assert.match(tab, /pendingReview > 0/);
});

test("filtro: texto da seleção distingue recorte e fora do recorte", () => {
  assert.equal(
    selectionScopeText({ filtered: 2062, selectedInScope: 2, selectedTotal: 5 }),
    "2 selecionada(s) neste recorte, de 2062 filtrada(s) · 3 fora do recorte não entra(m) no lote"
  );
  assert.equal(selectionScopeText({ filtered: 10, selectedInScope: 0, selectedTotal: 0 }),
    "0 selecionada(s) neste recorte, de 10 filtrada(s)");
});

test("caixa de categoria alcança registros sem categoria", () => {
  const view = readFileSync("app/components/finance/movimentacoes-view.tsx", "utf8");
  assert.match(view, /__sem_categoria__/);
  assert.match(view, /UNCATEGORIZED_LABEL/);
  assert.match(view, /countUncategorized\(records\)/);
  const common = readFileSync("app/components/finance/common.tsx", "utf8");
  assert.match(common, /categoryLabel\(record\.category\)/);
});

test("transparência deduplica proposta auditoria+linha e repetição seguida", () => {
  const audit = transparencyLineFromAudit({
    id: 1, event_type: "rubi.proposal.created", occurred_at: "2026-12-24T15:00:00Z",
    metadata: { proposalId: "p1" }
  })!;
  const proposal = transparencyLineFromProposal({ id: "p1", status: "pending", requested_at: "2026-12-24T15:00:30Z" });
  const sync = (id: string, at: string) => ({ id, at, kind: "registro" as const, text: "Aprendizado · registro atualizado", layer: "Auditoria" as const, detail: [] });
  const lines = mergeTransparencyLines([audit, proposal, sync("s1", "2026-12-24T14:00:00Z"), sync("s2", "2026-12-24T13:00:00Z")]);
  assert.equal(lines.filter((l) => l.kind === "proposta").length, 1);
  assert.equal(lines.filter((l) => l.text.startsWith("Aprendizado")).length, 1);
});

test("transparência e Torre exibem hora em America/Bahia", () => {
  const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
  const torre = readFileSync("app/components/executive/torre-controle/rubi-torre.tsx", "utf8");
  assert.match(hud, /timeZone: "America\/Bahia"/);
  assert.ok((torre.match(/America\/Bahia/g) ?? []).length >= 3);
});
