import test from "node:test"; import assert from "node:assert/strict";
import { matchMemory, readyFirst } from "../lib/match-memory.js";
test("memória explica valor direção janela contraparte",()=>{const m=matchMemory({amount:100,date:"2026-11-10",direction:"saída"},{amount:100,dueDate:"2026-11-08",customerName:"ACME"});assert.match(m,/valor exato/);assert.match(m,/2 dia/);assert.match(m,/ACME/);});
test("prontos primeiro",()=>{assert.deepEqual(readyFirst([{id:"a"},{id:"b"}],new Set(["b"])).map(x=>x.id),["b","a"]);});

test("divergente não é exato",()=>{const m=matchMemory({amount:4000,date:"2026-11-03",direction:"saída"},{amount:2642.92,dueDate:"2026-10-30",customerName:"RRT"});assert.doesNotMatch(m,/valor exato/);assert.match(m,/divergente/);assert.match(m,/conferência/);});
import { titleComparisonAmount } from "../lib/match-memory.js";
test("liquidado compara pelo pago, nunca saldo zero",()=>{assert.equal(titleComparisonAmount({status:"baixado",balance:0,paidAmount:488.46,amount:488.46}),488.46);assert.match(matchMemory({amount:488.46,date:"2026-12-17",direction:"entrada"},{status:"baixado",balance:0,paidAmount:488.46,amount:488.46,dueDate:"2026-12-17",customerName:"MARCOS"}),/valor exato/);});
