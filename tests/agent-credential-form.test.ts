import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  credentialModelProviderMismatch,
  credentialSaveNotice,
  nextCredentialModel
} from "../lib/agent-credential-form";

test("credencial: Jev -> Groq restaura o modelo padrão do Groq", () => {
  assert.equal(
    nextCredentialModel({
      currentProvider: "groq",
      nextProvider: "jev",
      currentModel: "openai/gpt-oss-120b"
    }),
    "jev-1.14.0"
  );
  assert.equal(
    nextCredentialModel({
      currentProvider: "jev",
      nextProvider: "groq",
      currentModel: "jev-1.14.0"
    }),
    "openai/gpt-oss-120b"
  );
  assert.equal(
    nextCredentialModel({
      currentProvider: "jev",
      nextProvider: "gemini",
      currentModel: "jev-1.14.0"
    }),
    "gemini-2.5-flash"
  );
});

test("credencial: edição manual fora dos padrões é preservada ao trocar provedor", () => {
  assert.equal(
    nextCredentialModel({
      currentProvider: "groq",
      nextProvider: "jev",
      currentModel: "modelo-manual-da-operacao"
    }),
    "modelo-manual-da-operacao"
  );
  assert.equal(
    nextCredentialModel({
      currentProvider: "jev",
      nextProvider: "groq",
      currentModel: ""
    }),
    "openai/gpt-oss-120b"
  );
});

test("credencial: aviso distingue payload inválido, teste recusado e falha ao salvar", () => {
  assert.match(
    credentialSaveNotice(400, {
      error: "invalid_credential_payload",
      detail: "invalid_model"
    }),
    /Não salvou: dados inválidos \(invalid_model\)/
  );
  assert.match(
    credentialSaveNotice(422, {
      verified: false,
      error: "credential_test_failed",
      detail: "chave_recusada",
      credential: { lastError: "chave_recusada" }
    }),
    /Credencial salva, mas o teste foi recusado: chave_recusada/
  );
  assert.match(
    credentialSaveNotice(502, { error: "agent_api_credentials_save_failed" }),
    /Não salvou: falha ao gravar a credencial \(agent_api_credentials_save_failed\)/
  );
  assert.match(
    credentialSaveNotice(200, { verified: true }),
    /salva e verificada/
  );
});

test("credencial: aviso nunca ecoa texto livre que possa conter chave", () => {
  const notice = credentialSaveNotice(502, {
    error: "falhou com a chave gsk_segredo_exposto"
  });
  assert.equal(notice.includes("gsk_segredo_exposto"), false);
  assert.match(notice, /HTTP 502/);
});

test("contrato local: UI usa transição de modelo e API detalha erro sem chave", () => {
  const ui = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  assert.match(ui, /nextCredentialModel/);
  assert.match(ui, /credentialSaveNotice\(res\.status, json\)/);
  assert.doesNotMatch(ui, /if \(e\.target\.value === "jev"\) setCredModel/);

  const route = readFileSync("app/api/agents/api-credentials/route.ts", "utf8");
  assert.match(route, /detail: invalidDetail/);
  assert.match(route, /error: "credential_test_failed"/);
  assert.match(route, /detail: test\.error/);
});

test("regressão Jev -> Groq: servidor recusa modelo padrão de outro provedor antes do teste", () => {
  assert.deepEqual(
    credentialModelProviderMismatch("groq", "jev-1.14.0"),
    { expectedModel: "openai/gpt-oss-120b", receivedModel: "jev-1.14.0" }
  );
  assert.deepEqual(
    credentialModelProviderMismatch("jev", "openai/gpt-oss-120b"),
    { expectedModel: "jev-1.14.0", receivedModel: "openai/gpt-oss-120b" }
  );
  assert.equal(credentialModelProviderMismatch("groq", "openai/gpt-oss-120b"), null);
  assert.equal(credentialModelProviderMismatch("groq", "modelo-manual-da-operacao"), null);

  assert.match(
    credentialSaveNotice(400, {
      error: "invalid_credential_payload",
      detail: "model_provider_mismatch",
      expectedModel: "openai/gpt-oss-120b",
      receivedModel: "jev-1.14.0"
    }),
    /model_provider_mismatch.*Modelo esperado: openai\/gpt-oss-120b/
  );

  const route = readFileSync("app/api/agents/api-credentials/route.ts", "utf8");
  const mismatchIndex = route.indexOf("credentialModelProviderMismatch(provider, model)");
  const testIndex = route.indexOf("const test = provider ===");
  assert.equal(mismatchIndex >= 0 && testIndex > mismatchIndex, true);
  assert.match(route, /detail: "model_provider_mismatch"/);
});
