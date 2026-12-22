import assert from "node:assert/strict";
import test from "node:test";
import { competenceFromPeriod } from "../lib/monthly-cycle";
import { BANKING_CENTRAL, BANKING_CENTRAL_SECTIONS, isBankingCentralSection, platformLabel } from "../lib/platform-names";
import { searchPlatformResources } from "../lib/resource-search";
import { ALL_NAV_ITEMS } from "../app/types/workspace";

const all = { finance: true, reconciliation: true, logistics: true, audit: true };
const ref = new Date(2026, 11, 22); // 22/12/2026 local

test("ciclo mensal: período de um mês vira competência", () => {
  assert.equal(competenceFromPeriod({ option: "current_month" }, ref), "2026-12");
  assert.equal(competenceFromPeriod({ option: "last_month" }, ref), "2026-11");
  assert.equal(competenceFromPeriod({ option: "last_month" }, new Date(2027, 0, 5)), "2026-12");
  assert.equal(
    competenceFromPeriod({ option: "custom", startDate: "2026-11-01", endDate: "2026-11-30" }, ref),
    "2026-11"
  );
  assert.equal(competenceFromPeriod({ option: "custom", startDate: "2026-11-15", endDate: "" }, ref), "2026-11");
});

test("ciclo mensal: período sem mês único não finge competência", () => {
  for (const option of ["all", "30", "90", "365", "year"] as const) {
    assert.equal(competenceFromPeriod({ option }, ref), null, option);
  }
  assert.equal(
    competenceFromPeriod({ option: "custom", startDate: "2026-10-01", endDate: "2026-11-30" }, ref),
    null
  );
  assert.equal(competenceFromPeriod({ option: "custom", startDate: "", endDate: "" }, ref), null);
  assert.equal(competenceFromPeriod({ option: "custom", startDate: "lixo", endDate: "2026-11-30" }, ref), null);
});

test("central de gestão bancária: nome canônico reúne Entradas, Conciliar e Fechamento", () => {
  assert.equal(BANKING_CENTRAL.label, "Central de Gestão Bancária");
  assert.deepEqual([...BANKING_CENTRAL_SECTIONS], ["integracao-omie", "conciliacao", "ciclo-mensal"]);
  assert.deepEqual(BANKING_CENTRAL_SECTIONS.map((section) => platformLabel(section)), [
    "Entradas",
    "Conciliar",
    "Fechamento"
  ]);
  assert.equal(isBankingCentralSection("conciliacao"), true);
  assert.equal(isBankingCentralSection("visao-geral"), false);
});

test("navegação da Central segue a ordem do processo, sem módulo Ciclo Mensal", () => {
  const central = ALL_NAV_ITEMS.filter((item) => isBankingCentralSection(item.id));
  assert.deepEqual(central.map((item) => item.label), ["Entradas", "Conciliar", "Fechamento"]);
  assert.equal(ALL_NAV_ITEMS.some((item) => item.label === "Ciclo Mensal"), false);
  // A licença continua sendo a de reconciliação: renomear não muda acesso.
  assert.equal(central.every((item) => item.module === "reconciliation"), true);
});

test("busca encontra a Central pelo nome e rotula o módulo", () => {
  const results = searchPlatformResources("central de gestão bancária", all);
  assert.ok(results.length > 0);
  assert.ok(results.every((resource) => resource.moduleLabel === "Central de Gestão Bancária"));
  assert.equal(searchPlatformResources("gestão bancária extrato", all)[0]?.section, "integracao-omie");
  const financeOnly = { finance: true, reconciliation: false, logistics: false, audit: false };
  assert.equal(searchPlatformResources("gestão bancária", financeOnly).length, 0);
});
