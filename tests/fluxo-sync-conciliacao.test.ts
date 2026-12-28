import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const view=readFileSync("app/components/finance/omie-read-only-view.tsx","utf8");
test("fluxo sync sequência no topo conciliação",()=>{
 assert.match(view,/Fluxo de sincronização Omie/);
 for(const label of ["Registro local","Títulos","Extrato","Conciliar"]) assert.match(view,new RegExp(label));
 assert.match(view,/SINCRONIZANDO/);
});
