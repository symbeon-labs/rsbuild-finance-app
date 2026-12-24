import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LGPD_INVENTORY, lgpdSummary, lgpdRequestDueAt, lgpdRequestOverdue,
  canTransitionLgpdRequest, decideLgpdErasure, retentionDue,
  maskDocument, maskEmail, maskPhone, incidentNotificationDueAt,
} from "../lib/lgpd";

test("inventário cobre categorias com base legal e minimização", () => {
  assert.ok(LGPD_INVENTORY.length >= 7);
  for (const item of LGPD_INVENTORY) {
    assert.ok(item.legalBasis && item.minimization && item.retentionRule);
    assert.equal(item.sensitive, false);
  }
  assert.equal(lgpdSummary().responseDays, 15);
});

test("prazo do titular e atraso", () => {
  const received = new Date("2026-12-24T12:00:00Z");
  assert.equal(lgpdRequestDueAt(received).toISOString(), "2027-01-08T12:00:00.000Z");
  assert.equal(lgpdRequestOverdue(received, "recebida", new Date("2027-01-09T00:00:00Z")), true);
  assert.equal(lgpdRequestOverdue(received, "atendida", new Date("2027-02-01T00:00:00Z")), false);
});

test("transições de solicitação são governadas", () => {
  assert.equal(canTransitionLgpdRequest("recebida", "em_analise"), true);
  assert.equal(canTransitionLgpdRequest("recebida", "atendida"), false);
  assert.equal(canTransitionLgpdRequest("atendida", "em_analise"), false);
});

test("eliminação: obrigação legal recusa fundamentada, consentimento elimina canal", () => {
  assert.equal(decideLgpdErasure({ categoryKey: "movimentos", legalHold: false }).action, "recusar_fundamentado");
  assert.equal(decideLgpdErasure({ categoryKey: "whatsapp", legalHold: false }).action, "eliminar");
  assert.equal(decideLgpdErasure({ categoryKey: "usuarios", legalHold: true }).action, "recusar_fundamentado");
});

test("retenção vencida sinaliza revisão, sem apagar", () => {
  const item = LGPD_INVENTORY.find((i) => i.key === "movimentos")!;
  assert.equal(retentionDue(item, new Date("2020-01-01"), new Date("2026-01-01")), true);
  assert.equal(retentionDue(item, new Date("2026-01-01"), new Date("2026-06-01")), false);
});

test("máscaras de minimização", () => {
  assert.equal(maskDocument("123.456.789-09"), "***.456.***-09");
  assert.match(maskDocument("12.345.678/0001-90"), /^\*\*\.\*\*\*\./);
  assert.equal(maskEmail("maria@empresa.com.br"), "m***@empresa.com.br");
  assert.equal(maskPhone("+55 71 99999-1234"), "***1234");
});

test("incidente: comunicação em 3 dias úteis", () => {
  // 2026-12-24 é quinta; +3 dias úteis = terça 2026-12-29.
  const due = incidentNotificationDueAt(new Date("2026-12-24T12:00:00"));
  assert.equal(due.getDate(), 29);
});

import { LGPD_PROTOCOL_RULES, lgpdGaps, lgpdProposalFromGap } from "../lib/lgpd-protocol";

test("protocolo: regras com linguagem cliente e governança, aprovação humana onde importa", () => {
  assert.ok(LGPD_PROTOCOL_RULES.length >= 8);
  for (const rule of LGPD_PROTOCOL_RULES) {
    assert.ok(rule.clientText && rule.governanceText && rule.auditEvent);
    assert.ok(!/jev|groq|modelo/i.test(rule.clientText));
  }
  const erasure = LGPD_PROTOCOL_RULES.find((r) => r.key === "eliminacao_governada")!;
  assert.equal(erasure.requiresHumanApproval, true);
});

test("gaps viram proposta que não executa sozinha", () => {
  const gaps = lgpdGaps({ dpoConfigured: false, overdueRequests: 2, openIncidents: 1, retentionDueCategories: ["movimentos"] });
  assert.equal(gaps.length, 4);
  const proposal = lgpdProposalFromGap(gaps[0]);
  assert.equal(proposal.executes, false);
  assert.equal(proposal.requiresHumanApproval, true);
});


import { resolveLgpdProtocol, LGPD_UNIVERSAL_CORE } from "../lib/lgpd-protocol";

test("núcleo universal + personalização sem afrouxar", () => {
  const ok = resolveLgpdProtocol({ dpoEmail: "dpo@empresa.com.br", responseDays: 10 });
  assert.equal(ok.valid, true);
  assert.equal(ok.workspace.responseDays, 10);
  assert.equal(ok.core.automaticErasure, false);
  const bad = resolveLgpdProtocol({ responseDays: 30, retentionDaysByCategory: { movimentos: 365 } });
  assert.equal(bad.valid, false);
  assert.equal(bad.errors.length, 2);
  assert.equal(LGPD_UNIVERSAL_CORE.crossWorkspaceAccess, false);
});
