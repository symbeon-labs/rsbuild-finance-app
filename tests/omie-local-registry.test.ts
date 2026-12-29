import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  buildLocalRegistryStatus,
  omieSyncBackoffUntil,
} from "../lib/omie/local-registry-status";
import {
  executeOmieCall,
  omieCallAccountingSnapshot,
  runWithOmieCallAccounting,
} from "../lib/omie/read-only-client";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const NOW = new Date("2026-12-24T11:30:00.000Z");

test("estado local: dados persistidos valem mesmo com última tentativa limitada", () => {
  const status = buildLocalRegistryStatus({
    credentialsConfigured: true,
    payablesCount: 1555,
    receivablesCount: 282,
    lastSync: { at: "2026-12-24T11:28:00.000Z", mode: "full", payablesSynced: 1555, receivablesSynced: 282 },
    attempts: [
      { at: "2026-12-24T11:29:30.000Z", outcome: "failed", failureCode: "omie_rate_limited", mode: "incremental", omieCalls: 3 },
      { at: "2026-12-24T11:28:00.000Z", outcome: "success", failureCode: null, mode: "full", omieCalls: 42 },
    ],
    now: NOW,
  });
  assert.equal(status.source, "local_registry");
  assert.equal(status.registry.total, 1837);
  assert.equal(status.registry.hasData, true);
  assert.match(status.warning ?? "", /registro local abaixo continua válido/);
  assert.equal(status.lastFailure?.rateLimited, true);
  // Backoff de 1min a partir da falha das 11:29:30.
  assert.equal(status.syncAllowedAt, "2026-12-24T11:30:30.000Z");
  assert.equal(status.consumption.lastSyncCalls, 42);
  assert.equal(status.consumption.recent[0].omieCalls, 3);
});

test("backoff exponencial em rate limit, sucesso zera", () => {
  const fail = (at: string) => ({ at, outcome: "failed" as const, failureCode: "omie_rate_limited", mode: "incremental" });
  assert.equal(
    omieSyncBackoffUntil([fail("2026-12-24T11:29:30.000Z")], NOW)?.toISOString(),
    "2026-12-24T11:30:30.000Z"
  );
  assert.equal(
    omieSyncBackoffUntil([fail("2026-12-24T11:29:30.000Z"), fail("2026-12-24T11:28:00.000Z")], NOW)?.toISOString(),
    "2026-12-24T11:31:30.000Z"
  );
  assert.equal(
    omieSyncBackoffUntil([
      { at: "2026-12-24T11:29:00.000Z", outcome: "success", failureCode: null, mode: "incremental" },
      fail("2026-12-24T11:28:00.000Z"),
    ], NOW),
    null
  );
  // Backoff vencido libera.
  assert.equal(omieSyncBackoffUntil([fail("2026-12-24T11:20:00.000Z")], NOW), null);
});

test("contabilidade conta cada chamada à Omie, inclusive retry limitado", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ faultstring: "Consumo redundante detectado. Aguarde 1 segundos", faultcode: "SOAP-ENV:Client-102" }), { status: 500 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const snapshot = await runWithOmieCallAccounting(async () => {
    await executeOmieCall({
      credentials: { appKey: "k", appSecret: "s" },
      path: "financas/contareceber",
      call: "ListarContasReceber",
      param: [{}],
      fetchImpl,
      sleep: async () => undefined,
    });
    return omieCallAccountingSnapshot();
  });
  assert.equal(snapshot?.calls, 2);
  assert.equal(snapshot?.byCall.ListarContasReceber, 2);
});

test("abertura de tela não chama a Omie: rota status/titles só lê o banco", () => {
  const route = read("app/api/omie/read-only/route.ts");
  assert.doesNotMatch(route, /fetchOmieConnection|executeOmieCall|resolveStoredOrgOmieCredentials/);
  assert.match(route, /buildLocalRegistryStatus/);
  assert.match(route, /hasActiveStoredOmieCredentials/);
  const view = read("app/components/finance/omie-read-only-view.tsx");
  assert.doesNotMatch(view, /Sem conexão|Percepção indisponível|Omie conectado/);
  assert.match(view, /Registro local/);
  assert.match(view, /sem chamar a Omie ao abrir/);
  assert.match(view, /Última sincronização/);
});

test("sync: fila única por organização, backoff e consumo na auditoria", () => {
  const route = read("app/api/omie/sync-titles/route.ts");
  assert.match(route, /claimOmieSyncLock/); // fila única no banco (lote 3)
  assert.doesNotMatch(route, /syncInFlight/);
  assert.match(read("lib/api/omie-sync-lock.ts"), /omie_sync_in_progress/);
  assert.match(route, /omieSyncBackoffUntil/);
  assert.match(route, /FULL_SYNC_COOLDOWN_MS/);
  assert.match(route, /integration\.omie_sync_failed/);
  assert.match(route, /omieCalls: omieCallAccountingSnapshot\(\)/);
  assert.match(route, /runWithOmieCallAccounting/);
  // Incremental com watermark continua sendo o caminho normal.
  assert.match(route, /changedFrom: omieDate\(new Date\(lastSync\.watermarkAt/);
  const card = read("app/components/admin/omie-integration-card.tsx");
  assert.match(card, /Consumo Omie por sincronização/);
});

test("botão sincronizar mostra progresso real e Rubi aprendendo", () => {
  const view = read("app/components/finance/omie-read-only-view.tsx");
  assert.match(view, /Rubi aprendendo — atualizando só o que não temos/);
  assert.match(view, /Verificando alterações desde a última sincronização/);
  assert.match(view, /Registro atualizado:/);
  assert.match(view, /sync-spin-icon/);
  assert.match(view, /sync-packet/);
  assert.match(view, /RubiPresence/);
  const css = read("app/globals.css");
  assert.match(css, /@keyframes sync-packet-travel/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.sync-spin-icon/);
});

test("resultado do sync sobe no terminal como aprendizado registrado", async () => {
  const { transparencyLineFromAudit } = await import("../lib/rubi-transparency");
  const line = transparencyLineFromAudit({
    id: 1,
    event_type: "integration.omie_titles_synced",
    occurred_at: "2026-12-24T11:28:00.000Z",
    metadata: { mode: "incremental", payables: { synced: 12 }, receivables: { synced: 3 }, omieCalls: { calls: 5 } },
  });
  assert.match(line?.text ?? "", /Aprendizado · registro atualizado \(só alterações/);
  assert.match(line?.text ?? "", /12 a pagar e 3 a receber · 5 chamadas/);
  const failed = transparencyLineFromAudit({
    id: 2,
    event_type: "integration.omie_sync_failed",
    occurred_at: "2026-12-24T11:29:00.000Z",
    metadata: { code: "omie_rate_limited" },
  });
  assert.match(failed?.text ?? "", /limitou o consumo; registro local preservado/);
  const route = read("app/api/rubi/transparency/route.ts");
  assert.match(route, /integration\.omie_titles_synced/);
});
