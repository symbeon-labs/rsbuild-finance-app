import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pendingRecordIds } from "../lib/reconciled-counter";
import { reconciliationIndicators } from "../lib/reconciliation-indicators";

const rec = (id:string,status:string,category?:string)=>({id,status,category,description:id,amount:1,direction:"entrada",date:"2026-01-01"});
test("Torre e mesa: conciliado legado sem decisão não conta pendente nem duplica",()=>{
  const records=[rec("1","pendente"),rec("2","conciliado"),rec("3","conciliado"),rec("4","ignorado"),{...rec("5","ignorado","Trilha de agregados: lote"),description:"PAGAMENTO DE BOLETO DDA"}];
  assert.deepEqual([...pendingRecordIds(records)],["1"]);
  assert.equal(reconciliationIndicators(records,[]).pendingCount,1);
  const desk=readFileSync("app/components/finance/conciliacao/use-conciliacao.ts","utf8");
  assert.match(desk,/pendingRecordIds\(bankRecords, activeBankRecordIds\)/);
});
test("auditoria QA/cliente: owner/admin lê próprio workspace, sem gate só RSBUILD",()=>{
  const route=readFileSync("app/api/audit-events/route.ts","utf8");
  assert.doesNotMatch(route,/platform_audit_forbidden/);
  assert.match(route,/requireOrgContext\(request, organizationId, \["owner", "admin"\], "audit"\)/);
  assert.match(route,/shouldFilterPlatformSessions = !isRsbuildOrganizationSlug/);
});
