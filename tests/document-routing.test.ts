import test from "node:test"; import assert from "node:assert/strict";
import { routeStatementToFolder } from "../lib/import-guard";
const preview:any={bankName:"Itaú Unibanco",competence:"2026-11",count:1,totalIn:0,totalOut:0,net:0,identities:[]};
test("routes to mapped bank folder",()=>{assert.deepEqual(routeStatementToFolder(preview,["Itaú","Safra"]),{ok:true,bank:"Itaú",month:"2026-11"})});
test("unmapped bank signals, no invented folder",()=>{const r=routeStatementToFolder(preview,["Safra"]);assert.equal(r.ok,false);assert.match(r.error!,/não mapeado/)});
