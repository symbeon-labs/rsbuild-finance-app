import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  classifyIntent, hashOptinCode, inspectOfx, normalizePhoneE164,
  parseWebhookPayload, verifyWebhookChallenge, verifyWebhookSignature,
  whatsappConfigFromEnv, dailyAuditAnomalies, formatDailyAuditSummary, isDailyAuditDue, type InboundWhatsAppMessage
} from "../lib/rubi-whatsapp";
import { processWhatsAppMessage, type WhatsAppIdentity, type WhatsAppPorts } from "../lib/rubi-whatsapp-core";

const config = { verifyToken: "vt", appSecret: "secret", accessToken: "at", phoneNumberId: "123" };

test("fail-closed sem configuração e assinatura HMAC oficial", () => {
  assert.equal(whatsappConfigFromEnv({}), null);
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "vt", challenge: "42" }, null), null);
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "vt", challenge: "42" }, config), "42");
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "x", challenge: "42" }, config), null);
  const body = JSON.stringify({ entry: [] });
  const sig = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
  assert.equal(verifyWebhookSignature(body, sig, config), true);
  assert.equal(verifyWebhookSignature(body, "sha256=deadbeef", config), false);
  assert.equal(verifyWebhookSignature(body, sig, null), false);
});

test("payload oficial, telefone e intenções fechadas", () => {
  const messages = parseWebhookPayload({ entry: [{ changes: [{ value: { messages: [
    { id: "w1", from: "5571999999999", type: "text", text: { body: "estado do dia" } },
    { id: "w2", from: "5571888888888", type: "document", document: { id: "m1", filename: "extrato.ofx", mime_type: "application/x-ofx" } }
  ] } }] }] });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].fromPhoneE164, "+5571999999999");
  assert.equal(messages[1].kind, "document");
  assert.equal(normalizePhoneE164("(71) 99999-9999"), "+5571999999999");
  assert.deepEqual(classifyIntent("título 00054917 já baixou?"), { intent: "titulo", documentNumber: "00054917" });
  assert.equal(classifyIntent("confirmar 123456").intent, "optin");
  assert.equal(classifyIntent("apaga tudo").intent, "desconhecida");
});

const OFX = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0341<BRANCHID>7421<ACCTID>99656-7</BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261110<TRNAMT>100.00<FITID>a1<NAME>PIX</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261111<TRNAMT>-50.00<FITID>a2<NAME>TARIFA</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test("OFX: competência, banco mapeado e não mapeado sem inventar pasta", () => {
  const mapped = inspectOfx(new TextEncoder().encode(OFX), "extrato.ofx", ["Itaú"]);
  assert.equal(mapped.isOfx, true);
  assert.equal(mapped.movementCount, 2);
  assert.equal(mapped.competence, "2026-11");
  assert.equal(mapped.bankFolder, "Itaú");
  const unmapped = inspectOfx(new TextEncoder().encode(OFX), "extrato.ofx", ["Safra"]);
  assert.equal(unmapped.bankMapped, false);
  assert.equal(unmapped.bankFolder, null);
});

function fakePorts(identity: WhatsAppIdentity | null, overrides: Partial<WhatsAppPorts> = {}) {
  const sent: string[] = [];
  const claimed = new Set<string>();
  const ports: WhatsAppPorts = {
    claimMessage: async (msg) => !claimed.has(msg.waMessageId) && Boolean(claimed.add(msg.waMessageId)),
    findIdentity: async () => identity,
    activateIdentity: async () => { if (identity) identity.status = "active"; },
    dayState: async () => ({ pendingMovements: 2469, reconciledMovements: 5, pendingProposals: 2 }),
    lookupTitle: async (_org, doc) => ({ found: true, documentNumber: doc, statusLabel: "baixado", amountMinor: 338403, dueDate: "2026-11-10" }),
    downloadMedia: async () => ({ bytes: new TextEncoder().encode(OFX), mimeType: "application/x-ofx" }),
    mappedBanks: async () => ["Itaú"],
    archiveDocument: async () => ({ archived: true, duplicate: false, folderLabel: "Documentos 2026-11", reason: null }),
    audit: async () => {},
    finishMessage: async () => {},
    sendText: async (_to, text) => { sent.push(text); return true; },
    ...overrides
  };
  return { ports, sent };
}

const baseIdentity = (patch: Partial<WhatsAppIdentity> = {}): WhatsAppIdentity => ({
  id: "id1", organizationId: "org-qa", organizationSlug: "mundo_sabor_qa",
  organizationEnvironment: "qa", displayName: "Operadora", role: "operator",
  scopes: ["estado_dia", "titulo", "entrada_documento", "auditoria_diaria"],
  status: "active", optinCodeHash: null, optinExpiresAt: null, ...patch
});
const textMsg = (text: string, id = "w1"): InboundWhatsAppMessage => ({
  waMessageId: id, fromPhoneE164: "+5571999999999", kind: "text", text,
  mediaId: null, filename: null, mimeType: null
});

test("desconhecido e revogado: só orientação, zero dado", async () => {
  for (const identity of [null, baseIdentity({ status: "revoked" }), baseIdentity({ status: "suspended" })]) {
    const { ports, sent } = fakePorts(identity);
    const outcome = await processWhatsAppMessage(ports, textMsg("estado do dia"));
    assert.match(outcome.status, /^refused_/);
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0], /2469|pendente\(s\)/);
  }
});

test("produção recusa fechado; QA lê estado e título do registro", async () => {
  const prod = fakePorts(baseIdentity({ organizationSlug: "mundo_sabor", organizationEnvironment: "production" }));
  assert.equal((await processWhatsAppMessage(prod.ports, textMsg("estado do dia"))).status, "refused_environment");
  assert.doesNotMatch(prod.sent[0], /2469/);

  const qa = fakePorts(baseIdentity());
  assert.equal((await processWhatsAppMessage(qa.ports, textMsg("estado do dia"))).status, "answered");
  assert.match(qa.sent[0], /2469 movimento\(s\) pendente\(s\)/);
  await processWhatsAppMessage(qa.ports, textMsg("título 00054917 já baixou?", "w2"));
  assert.match(qa.sent[1], /baixado/);
});

test("opt-in: sem código não libera; com código ativa", async () => {
  const identity = baseIdentity({
    status: "pending_optin", optinCodeHash: hashOptinCode("123456"),
    optinExpiresAt: new Date(Date.now() + 3600_000).toISOString()
  });
  const { ports, sent } = fakePorts(identity);
  assert.equal((await processWhatsAppMessage(ports, textMsg("estado do dia"))).status, "refused_optin");
  assert.doesNotMatch(sent[0], /2469/);
  assert.equal((await processWhatsAppMessage(ports, textMsg("confirmar 123456", "w2"))).status, "answered");
  assert.equal(identity.status, "active");
});

test("idempotência, OFX arquivado, duplicado e banco não mapeado", async () => {
  const doc: InboundWhatsAppMessage = {
    waMessageId: "d1", fromPhoneE164: "+5571999999999", kind: "document", text: "",
    mediaId: "m1", filename: "extrato.ofx", mimeType: "application/x-ofx"
  };
  const first = fakePorts(baseIdentity());
  assert.equal((await processWhatsAppMessage(first.ports, doc)).status, "archived");
  assert.match(first.sent[0], /2 movimento\(s\)/);
  assert.equal((await processWhatsAppMessage(first.ports, doc)).status, "duplicate");
  assert.equal(first.sent.length, 1);

  const dup = fakePorts(baseIdentity(), {
    archiveDocument: async () => ({ archived: false, duplicate: true, folderLabel: null, reason: "duplicate_hash" })
  });
  assert.equal((await processWhatsAppMessage(dup.ports, doc)).status, "duplicate");

  const unmapped = fakePorts(baseIdentity(), { mappedBanks: async () => ["Safra"] });
  const outcome = await processWhatsAppMessage(unmapped.ports, doc);
  assert.equal(outcome.status, "answered");
  assert.match(unmapped.sent[0], /não está mapeado/);
});

test("isolamento: leitura sempre no workspace do vínculo", async () => {
  const seen: string[] = [];
  const { ports } = fakePorts(baseIdentity({ organizationId: "org-a" }), {
    dayState: async (org) => { seen.push(org); return { pendingMovements: 1, reconciledMovements: 0, pendingProposals: 0 }; }
  });
  await processWhatsAppMessage(ports, textMsg("estado do dia"));
  assert.deepEqual(seen, ["org-a"]);
});

test("auditoria diária: resumo, anomalia e horário", () => {
  const facts = {
    dateLabel: "2026-12-24", whatsappQuestions: 3, whatsappRefusals: 1,
    filesArchived: 2, filesDuplicated: 1, proposalsPending: 4,
    proposalsOlderThan7Days: 2, operatorDecisions: 5,
    pendingMovements: 100, reconciledMovements: 20
  };
  assert.equal(dailyAuditAnomalies(facts).length, 3);
  const summary = formatDailyAuditSummary(facts);
  assert.match(summary, /Auditoria diária da Rubi/);
  assert.match(summary, /Nada foi executado/);
  assert.equal(isDailyAuditDue(new Date("2026-12-24T12:30:00Z"), "09:30", "America/Bahia"), true);
  assert.equal(isDailyAuditDue(new Date("2026-12-24T11:00:00Z"), "09:30", "America/Bahia"), false);
});

import { whatsappConfigStatus, whatsappLockedView, WHATSAPP_WEBHOOK_PATH } from "../lib/rubi-whatsapp-config";
import { readFileSync } from "node:fs";

test("configuração WhatsApp: status sem segredo e cadeado do cliente", () => {
  const env = {
    WHATSAPP_VERIFY_TOKEN: "segredo-1", WHATSAPP_APP_SECRET: "segredo-2",
    WHATSAPP_ACCESS_TOKEN: "segredo-3", WHATSAPP_PHONE_NUMBER_ID: "123456",
    WHATSAPP_DISPLAY_PHONE_NUMBER: "(71) 4000-0000"
  };
  const status = whatsappConfigStatus(env, false);
  assert.equal(status.connected, true);
  assert.equal(status.officialNumber, "+557140000000");
  assert.equal(status.webhookPath, WHATSAPP_WEBHOOK_PATH);
  const serialized = JSON.stringify(status);
  for (const secret of ["segredo-1", "segredo-2", "segredo-3", "123456"]) {
    assert.ok(!serialized.includes(secret), `status vazou ${secret}`);
  }
  const pending = whatsappConfigStatus({}, false);
  assert.equal(pending.connected, false);
  assert.equal(pending.missing.length, 4);
  assert.deepEqual(whatsappLockedView(), { state: "em_desenvolvimento", locked: true });
});

test("cadeado WhatsApp: servidor barra cliente e painel fica na Central", () => {
  const identities = readFileSync("app/api/rubi/whatsapp/identities/route.ts", "utf8");
  assert.ok(identities.includes("whatsapp_in_development"));
  assert.ok(identities.includes("isRsbuildPlatformAdmin"));
  const config = readFileSync("app/api/rubi/whatsapp/config/route.ts", "utf8");
  assert.ok(config.includes("whatsappLockedView"));
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  assert.ok(home.includes("<RubiWhatsAppPanel"));
  const panel = readFileSync("app/components/admin/rubi-whatsapp-panel.tsx", "utf8");
  assert.ok(panel.includes("Em desenvolvimento"));
  assert.ok(panel.includes("Ainda não liberado para a sua empresa"));
  // Jornada conexão → celulares → escopos → auditoria com estado real,
  // escopos em chips alternáveis e cadeado do cliente preservado.
  for (const label of ["Conexão", "Celulares", "Escopos", "Auditoria"]) {
    assert.ok(panel.includes(`label: "${label}"`), label);
  }
  assert.ok(panel.includes("aria-pressed"));
  assert.ok(panel.includes('role="switch"'));
  const css = readFileSync("app/globals.css", "utf8");
  assert.ok(css.includes(".wa-journey"));
  assert.ok(css.includes(".wa-chip.is-selected"));
});
