import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { torreProcessNav } from "../lib/torre-process-nav.js";
import type { TorreOpsStats } from "../lib/torre-rubi.js";

const stats: TorreOpsStats = {
  movementsCount: 4087,
  pendingReviewCount: 2062,
  periodBalance: -249244.42,
  titlesOpenCount: 1835,
  readyToSettleCount: 3,
  readyToSettleAmount: 1200,
  attentionCount: 1911,
  proofsPendingCount: 0,
  ordersCount: 0,
  totalBoxes: 0
};

test("trilha segue o processo real e leva à camada de ação", () => {
  const steps = torreProcessNav(stats, 34);
  assert.deepEqual(steps.map((s) => s.label), ["Entradas", "Conciliar", "Fechamento", "Auditoria"]);
  assert.deepEqual(steps.map((s) => s.target), ["integracao-omie", "conciliacao", "ciclo-mensal", "auditoria"]);
  assert.match(steps[0].status ?? "", /4\.087 movimentos/);
  assert.match(steps[1].status ?? "", /2\.062 aguardando revisão/);
  assert.equal(steps[1].attention, true);
  assert.match(steps[2].status ?? "", /3 prontos para baixa/);
  assert.match(steps[3].status ?? "", /34 alerta/);
});

test("sem leitura nenhum número é inventado", () => {
  const steps = torreProcessNav(undefined, undefined);
  assert.ok(steps.every((s) => s.status === null && s.attention === false));
});

test("abas obsoletas saíram do cabeçalho da Torre", () => {
  const header = readFileSync("app/components/executive/torre-controle/header.tsx", "utf8");
  for (const dead of ["Visão executiva", "Fluxo 7–60d", "Controladoria &amp; Trilha", "Evidências &amp; ERP", "Resultado de Caixa"]) {
    assert.ok(!header.includes(dead), `aba obsoleta ainda no cabeçalho: ${dead}`);
  }
  assert.match(header, /torreProcessNav/);
});
