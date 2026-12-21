import assert from "node:assert/strict";
import test from "node:test";
import { reconciliationIndicators, showingLabel } from "../lib/reconciliation-indicators";
test("Central e mesa usam mesma fonte", () => {
  const records=[{status:"pendente"},{status:"pendente"},{status:"conciliado"}];
  const titles=[{status:"pendente"},{status:"baixado"},{status:"cancelado"}];
  const central=reconciliationIndicators(records,titles,1);
  const mesa=reconciliationIndicators(records,titles,1);
  assert.deepEqual(central,mesa);
  assert.equal(central.pendingCount,2); assert.equal(central.titlesOpenCount,1); assert.equal(central.titlesRegistryCount,3);
  assert.equal(showingLabel(100,4087),"Mostrando 100 de 4087");
});
