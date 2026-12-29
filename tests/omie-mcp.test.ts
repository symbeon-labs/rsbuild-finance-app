import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAuthorizeUrl,
  createPkcePair,
  decideOmieMcpCall,
  isReadOnlyOmieOperation,
  redactOmieMcpSecrets,
  resolveOmieMcpConfig
} from "../lib/omie-mcp";

const config = {
  clientId: "client-teste",
  authorizeUrl: "https://api.omie.com.br/oauth/authorize",
  tokenUrl: "https://api.omie.com.br/oauth/token"
};
const base = {
  config, connected: true, operation: "ListarContasPagar",
  callsToday: 0, hasCapability: true, environment: "qa"
};


  test("fail-closed sem client ID/endpoints", () => {
    assert.equal(resolveOmieMcpConfig({} as unknown as NodeJS.ProcessEnv), null);
    assert.equal(decideOmieMcpCall({ ...base, config: null }).refusal, "not_configured");
  });

  test("recusa endpoint fora da Omie", () => {
    assert.equal(resolveOmieMcpConfig({
      OMIE_MCP_CLIENT_ID: "x",
      OMIE_MCP_AUTHORIZE_URL: "https://evil.example.com/oauth",
      OMIE_MCP_TOKEN_URL: "https://api.omie.com.br/oauth/token"
    } as unknown as NodeJS.ProcessEnv), null);
  });

  test("allowlist só leitura; escrita recusada antes de chamar", () => {
    assert.equal(isReadOnlyOmieOperation("ListarContasReceber"), true);
    // Allowlist fechada (lote 2): prefixo livre não entra.
    assert.equal(isReadOnlyOmieOperation("ConsultarContaPagar"), false);
    assert.equal(isReadOnlyOmieOperation("ListarQualquerCoisa"), false);
    for (const write of ["LancarPagamento", "AlterarContaPagar", "IncluirContaReceber", "ExcluirLancCC"]) {
      assert.equal(isReadOnlyOmieOperation(write), false);
      assert.equal(decideOmieMcpCall({ ...base, operation: write }).refusal, "write_refused");
    }
  });

  test("QA primeiro, capability e teto diário", () => {
    assert.equal(decideOmieMcpCall({ ...base, environment: "production" }).refusal, "environment_refused");
    assert.equal(decideOmieMcpCall({ ...base, hasCapability: false }).refusal, "capability_missing");
    assert.equal(decideOmieMcpCall({ ...base, callsToday: 100 }).refusal, "daily_limit");
    assert.equal(decideOmieMcpCall(base).allowed, true);
  });

  test("PKCE S256 e URL de autorização sem segredo", () => {
    const { verifier, challenge } = createPkcePair();
    assert.ok(verifier.length > 40);
    const url = buildAuthorizeUrl({
      config, redirectUri: "https://rsbuild-os.vercel.app/api/agents/omie-mcp/callback",
      state: "estado-selado", codeChallenge: challenge
    });
    assert.ok(url.includes("code_challenge_method=S256"));
    assert.ok(!url.includes(verifier));
  });

  test("token nunca vaza em resposta/log", () => {
    const redacted = JSON.stringify(redactOmieMcpSecrets({
      access_token: "segredo", nested: { authorization: "Bearer abc.def" }, ok: 1
    }));
    assert.ok(!redacted.includes("segredo"));
    assert.ok(!redacted.includes("abc.def"));
  });

