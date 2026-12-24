import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  RUBI_ROUTINE_INTERVAL_MS,
  formatRoutineCheck,
  routineCheckDue,
  sanitizeRoutineFacts
} from "../lib/rubi-routines.js";
import { transparencyLineFromAudit } from "../lib/rubi-transparency.js";

test("rotina só roda quando o intervalo venceu", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  assert.equal(routineCheckDue(null, now), true);
  assert.equal(routineCheckDue("2026-12-24T11:45:00Z", now), false);
  assert.equal(
    routineCheckDue(new Date(now.getTime() - RUBI_ROUTINE_INTERVAL_MS).toISOString(), now),
    true
  );
});

test("linha da rotina nasce das contagens reais registradas", () => {
  const line = transparencyLineFromAudit({
    id: 42,
    event_type: "rubi.routine.check",
    occurred_at: "2026-12-24T12:00:00Z",
    metadata: { pendingMovements: 2064, reconciledMovements: 502, pendingProposals: 2, documentsToReview: 3, executes: false }
  });
  assert.equal(line?.kind, "rotina");
  assert.match(line?.text ?? "", /Rotina · verificação do workspace/);
  assert.match(line?.text ?? "", /2064 movimento\(s\) pendente\(s\)/);
  assert.match(line?.text ?? "", /2 proposta\(s\) aguardando humano/);
  assert.match(line?.detail.map((d) => `${d.label}:${d.value}`).join(" ") ?? "", /nada executado sozinho/);
  assert.doesNotMatch(line?.text ?? "", /groq|jev|gpt|modelo/i);
});

test("rotina sem pendência diz nada pendente, sem inventar ação", () => {
  assert.match(
    formatRoutineCheck({ pendingMovements: 0, reconciledMovements: 10, pendingProposals: 0, documentsToReview: 0 }),
    /nada pendente · 10 conciliado/
  );
  assert.deepEqual(sanitizeRoutineFacts({ pendingMovements: -3, pendingProposals: "x" }), {
    pendingMovements: 0,
    reconciledMovements: 0,
    pendingProposals: 0,
    documentsToReview: 0
  });
});

test("rota executa a verificação e registra na auditoria com throttle", () => {
  const route = readFileSync("app/api/rubi/transparency/route.ts", "utf8");
  assert.match(route, /routineCheckDue/);
  assert.match(route, /RUBI_ROUTINE_EVENT/);
  assert.match(route, /financial_records/);
  assert.match(route, /executes: false/);
});

test("status da Rubi é Operacional ou Em espera, nunca Ativa/Inativa", () => {
  const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
  assert.match(hud, /"Operacional" : "Em espera"/);
  assert.doesNotMatch(hud, /"Ativa"|"Inativa"/);
});

test("celular: Central empilha em fluxo, terminal e mostrador sem sobreposição", () => {
  const css = readFileSync("app/shell-responsive.css", "utf8");
  const mobile = css.slice(css.lastIndexOf("Central da Rubi no celular"));
  assert.match(mobile, /flex-direction: column/);
  assert.match(mobile, /\.rubi-hud-stack \{\s+position: static/);
  assert.match(mobile, /\.rubi-instances \{\s+position: static/);
  assert.match(mobile, /\.rubi-color-control \{\s+position: static/);
  assert.match(mobile, /min\(168px, 46vw\)/);
  assert.match(mobile, /rubi-presence-float/);
});
