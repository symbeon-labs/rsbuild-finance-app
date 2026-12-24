import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  summarizeTorreTransparency,
  torreGauges,
  torreRubiLine,
  torreRubiState,
  type TorreOpsStats
} from "../lib/torre-rubi.js";
import type { TransparencyLine } from "../lib/rubi-transparency.js";

const stats: TorreOpsStats = {
  movementsCount: 4087,
  pendingReviewCount: 2062,
  periodBalance: -249244.42,
  titlesOpenCount: 1835,
  titlesRegistryCount: 6583,
  readyToSettleCount: 0,
  readyToSettleAmount: 0,
  readyToConferenceCount: 4,
  suggestedCount: 303,
  attentionCount: 1911,
  proofsPendingCount: 0,
  ordersCount: 0,
  totalBoxes: 0,
  observedAt: "2026-12-24T11:51:00.000Z"
};

test("estado da Rubi na Torre nasce da fonte única, sem fingir execução", () => {
  assert.equal(torreRubiState(undefined), "observando");
  assert.equal(torreRubiState(stats), "aguardando");
  assert.equal(torreRubiState({ ...stats, readyToSettleCount: 3 }), "propondo");
  assert.equal(torreRubiState({ ...stats, attentionCount: 0 }), "observando");
  assert.match(torreRubiLine(stats, false), /1911 itens pedem revisão/);
  assert.match(torreRubiLine(undefined, true), /Lendo a operação/);
});

test("mostradores da Torre são os mesmos números da Central, com fonte", () => {
  const gauges = torreGauges(stats);
  assert.equal(gauges.length, 4);
  assert.equal(gauges[0].value, "0");
  assert.match(gauges[0].hint, /4 exato\(s\) p\/ conferir/);
  assert.equal(gauges[1].value, "1911");
  assert.equal(gauges[2].value, "4087");
  assert.ok(Math.abs((gauges[2].proportion ?? 0) - 2062 / 4087) < 1e-9);
  assert.equal(gauges[3].value, "1835");
  for (const gauge of gauges) assert.ok(gauge.source.length > 0);
});

test("resumo de transparência só conta registro real", () => {
  const line = (kind: TransparencyLine["kind"], text: string, at: string): TransparencyLine => ({
    id: `${kind}-${at}`, at, kind, text, layer: "Auditoria", detail: []
  });
  const summary = summarizeTorreTransparency([
    line("proposta", "Proposta criada · aguardando decisão humana", "2026-12-24T10:00:00Z"),
    line("proposta", "Proposta aprovada · aguardando execução governada", "2026-12-24T10:05:00Z"),
    line("despertar", "Despertar · observou o estado e registrou", "2026-12-24T09:15:00Z"),
    line("despertar", "Despertar · observou o estado e registrou", "2026-12-24T12:15:00Z"),
    line("escalacao", "Escalação · enviada à Rubi Central", "2026-12-24T11:00:00Z"),
    line("rotina", "Rotina · verificação do workspace", "2026-12-24T11:30:00Z")
  ]);
  assert.equal(summary.pendingProposals, 2);
  assert.equal(summary.escalations, 1);
  assert.equal(summary.routines, 1);
  assert.equal(summary.lastWakeAt, "2026-12-24T12:15:00Z");
  assert.equal(summarizeTorreTransparency([]).lastWakeAt, null);
});

test("Torre usa a mesma Central da Rubi e a fonte única, sem contador próprio", () => {
  const rubiTorre = readFileSync("app/components/executive/torre-controle/rubi-torre.tsx", "utf8");
  assert.match(rubiTorre, /RubiCommandCenter/);
  assert.match(rubiTorre, /api\/rubi\/transparency/);
  const hook = readFileSync("app/components/executive/torre-controle/use-torre-controle.ts", "utf8");
  assert.match(hook, /opsStats\.readyToSettleCount/);
  const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
  assert.match(workspace, /opsStats=\{opsStats\}/);
});

test("Torre escaneia áreas, organiza registros e dá visão da diretoria", () => {
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /is-scanned/);
  assert.match(center, /scanRef/);
  const torre = readFileSync("app/components/executive/torre-controle/rubi-torre.tsx", "utf8");
  assert.match(torre, /REGISTROS SE ORGANIZANDO/);
  assert.match(torre, /VISÃO DA DIRETORIA/);
  assert.match(torre, /color: "#6fb3a6"/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /rubi-torre-sweep/);
  assert.match(css, /torre-record-in/);
});

test("Torre: terminal em fluxo abaixo do palco, sem sobrepor o texto", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.rubi-command-center\.is-torre \.rubi-hud-stack \{ position: static;/);
  assert.match(css, /\.rubi-command-center\.is-torre \.rubi-instances \{ position: static;/);
});
