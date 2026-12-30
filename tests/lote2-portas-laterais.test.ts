import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MANUAL_SOURCE_SYSTEM,
  isOmieWorkspace,
  manualSourceReference,
} from "../lib/manual-import-gate";
import {
  bindOmieMcpExecution,
  callOmieMcpTool,
  decideOmieMcpCall,
  isReadOnlyOmieOperation,
  resolveOmieMcpConfig,
} from "../lib/omie-mcp";

const read = (path: string) => readFileSync(path, "utf8");

// --- Importação manual: gate Omie + origem fixa do servidor ---

test("workspace Omie = slug homologado/promovido ou credencial configurada", () => {
  assert.equal(isOmieWorkspace({ slug: "mundo_sabor_qa" }), true);
  assert.equal(isOmieWorkspace({ slug: "mundo_sabor" }), true);
  assert.equal(isOmieWorkspace({ slug: "hub_acai", hasOmieCredentials: true }), true);
  assert.equal(isOmieWorkspace({ slug: "hub_acai", hasOmieCredentials: false }), false);
  assert.equal(isOmieWorkspace({ slug: "contart" }), false);
  assert.equal(MANUAL_SOURCE_SYSTEM, "manual_import");
  assert.equal(manualSourceReference("omie:123"), "manual_import:omie:123");
  assert.equal(manualSourceReference(undefined), null);
});

test("POST /api/titles fecha manual em workspace Omie e fixa source_system", () => {
  const route = read("app/api/titles/route.ts");
  assert.match(route, /checkManualImportGate/);
  assert.match(route, /manual_title_import_closed_omie_workspace/);
  assert.match(route, /sourceSystem: MANUAL_SOURCE_SYSTEM/);
  assert.doesNotMatch(route, /\(t as any\)\.sourceSystem/);
});

test("POST /api/erp-movements fecha manual em workspace Omie e fixa source_label", () => {
  const route = read("app/api/erp-movements/route.ts");
  assert.match(route, /checkManualImportGate/);
  assert.match(route, /manual_erp_import_closed_omie_workspace/);
  assert.match(route, /source_label: MANUAL_ERP_SOURCE_LABEL/);
  assert.doesNotMatch(route, /body\.sourceLabel\.slice/);
});

test("migration lote2: gate no RPC, trigger anti-forja e constraint de proveniência", () => {
  const migration = read("supabase/migrations/20270112000000_lote2_portas_laterais.sql");
  assert.match(migration, /is_omie_workspace/);
  assert.match(migration, /manual_title_import_closed_omie_workspace/);
  assert.match(migration, /manual_erp_import_closed_omie_workspace/);
  assert.match(migration, /receivable_titles_source_system_check/);
  assert.match(migration, /payable_titles_source_system_check/);
  assert.match(migration, /erp_snapshots_source_label_check/);
  assert.match(migration, /'manual_import'/);
  assert.doesNotMatch(migration, /item->>'sourceSystem'/);
});

// --- API Omie só na sincronização/fila/auditoria ---

test("GET /api/omie/titles lê registro local, zero chamada Omie", () => {
  const route = read("app/api/omie/titles/route.ts");
  assert.match(route, /local_registry/);
  assert.match(route, /source_system", "omie_api"/);
  assert.doesNotMatch(route, /listAllReceivableTitles|resolveOrgOmieCredentials|omie-client/);
});

test("validação de credencial é exceção declarada, auditada e com fila/cooldown", () => {
  const route = read("app/api/organization-integrations/route.ts");
  assert.match(route, /runAuditedOmieExceptionCall/);
  assert.doesNotMatch(route, /await listReceivableTitles/);
  const helper = read("lib/api/omie-call-audit.ts");
  assert.match(helper, /credential_validation_before_storage/);
  assert.match(helper, /omie_credential_validation_started/);
  assert.match(helper, /claimOmieSyncLock/); // fila única no banco (lote 3)
  assert.match(read("lib/api/omie-sync-lock.ts"), /omie_sync_in_progress/);
  assert.match(helper, /omie_validation_cooldown/);
  assert.match(helper, /omieCallAccountingSnapshot/);
});

test("price-tables dentro do sync audita antes e o desfecho, fail-closed", () => {
  const route = read("app/api/omie/sync-titles/route.ts");
  assert.match(route, /omie_price_tables_started/);
  assert.match(route, /omie_price_tables_listed/);
  assert.match(route, /omie_call_audit_unavailable/);
});

// --- MCP Omie: allowlist fechada, valida = executa ---

const mcpConfig = resolveOmieMcpConfig({
  OMIE_MCP_CLIENT_ID: "client-teste",
  OMIE_MCP_AUTHORIZE_URL: "https://api.omie.com.br/oauth/authorize",
  OMIE_MCP_TOKEN_URL: "https://api.omie.com.br/oauth/token",
} as unknown as NodeJS.ProcessEnv);
const mcpBase = {
  config: mcpConfig, connected: true, operation: "ListarContasPagar",
  callsToday: 0, hasCapability: true, environment: "qa",
};

test("MCP allowlist fechada: prefixo livre não entra", () => {
  assert.equal(isReadOnlyOmieOperation("ListarContasPagar"), true);
  assert.equal(isReadOnlyOmieOperation("ListarQualquerCoisa"), false);
  assert.equal(isReadOnlyOmieOperation("ConsultarContaPagar"), false);
  assert.equal(isReadOnlyOmieOperation("ListarResumo"), false);
  assert.equal(isReadOnlyOmieOperation("BaixarContaPagar"), false);
  assert.equal(
    decideOmieMcpCall({ ...mcpBase, operation: "ListarQualquerCoisa" }).refusal,
    "write_refused"
  );
});

test("MCP bypass valida-uma-executa-outra é recusado", () => {
  // toolName trocada pelo cliente
  assert.equal(
    decideOmieMcpCall({ ...mcpBase, toolName: "incluir_conta_pagar" }).refusal,
    "write_refused"
  );
  // operation validada é Listar, arguments tentam executar Baixar
  assert.equal(
    decideOmieMcpCall({
      ...mcpBase,
      arguments: { operation: "BaixarContaPagar", param: [{ nCodTitulo: 1 }] },
    }).refusal,
    "write_refused"
  );
  // operação escondida aninhada também recusa
  assert.equal(
    bindOmieMcpExecution({
      operation: "ListarContasPagar",
      arguments: { param: [{ call: "ExcluirContaPagar" }] },
    }),
    null
  );
  assert.equal(
    bindOmieMcpExecution({ operation: "ListarContasPagar", toolName: "outra_tool" }),
    null
  );
});

test("MCP execução amarrada: tool fixa, operação validada, sem credencial nos args", () => {
  const bound = bindOmieMcpExecution({
    operation: "ListarContasPagar",
    arguments: { param: [{ nPagina: 1 }], app_secret: "nao-atravessa" },
  });
  assert.deepEqual(bound, {
    toolName: "execute_operation",
    arguments: { param: [{ nPagina: 1 }], operation: "ListarContasPagar" },
  });
  assert.equal(decideOmieMcpCall(mcpBase).allowed, true);
});

test("MCP callOmieMcpTool recusa desvio antes do fetch", async () => {
  let fetched = false;
  const fetchImpl = (async () => {
    fetched = true;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  await assert.rejects(
    callOmieMcpTool({
      accessToken: "token-teste",
      toolName: "execute_operation",
      arguments: { operation: "BaixarContaPagar" },
      fetchImpl,
    }),
    /omie_mcp_execution_refused/
  );
  await assert.rejects(
    callOmieMcpTool({
      accessToken: "token-teste",
      toolName: "tool_do_cliente",
      arguments: { operation: "ListarContasPagar" },
      fetchImpl,
    }),
    /omie_mcp_execution_refused/
  );
  assert.equal(fetched, false);
});

test("rota MCP executa só o binding validado", () => {
  const route = read("app/api/agents/omie-mcp/route.ts");
  assert.match(route, /bindOmieMcpExecution/);
  assert.match(route, /toolName: bound\.toolName/);
  assert.doesNotMatch(route, /body\?\.toolName \?\? "execute_operation"/);
});
