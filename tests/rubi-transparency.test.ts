import assert from "node:assert/strict";
import test from "node:test";
import {
  activeInstanceOrganizationIds,
  mergeTransparencyLines,
  transparencyLineFromAudit,
  transparencyLineFromProposal
} from "../lib/rubi-transparency.js";
import { readFileSync } from "node:fs";


test("traduz despertar real sem expor provedor/modelo", () => {
    const line = transparencyLineFromAudit({ id: 1, event_type: "rubi.mother.wake", occurred_at: "2026-12-24T12:15:00Z" });
    assert.match(line?.text ?? "", /Despertar/);
    assert.doesNotMatch(line?.text ?? "", /groq|jev|gpt|modelo/i);
  });

test("intelligence.* vira função, nunca nome técnico", () => {
    const line = transparencyLineFromAudit({ id: 2, event_type: "intelligence.assigned", occurred_at: "2026-12-24T12:00:00Z" });
    assert.match(line?.text ?? "", /Inteligência consultada/);
  });

test("evento fora da Rubi não entra no terminal", () => {
    assert.equal(transparencyLineFromAudit({ id: 3, event_type: "session.login", occurred_at: "2026-12-24T12:00:00Z" }), null);
  });

test("cadeia da Decisão mostra fato, confiança e humano, sem nome técnico", () => {
    const line = transparencyLineFromAudit({
      id: 9, event_type: "rubi.mother.wake", occurred_at: "2026-12-24T12:15:00Z",
      metadata: { consultedIntelligences: true, confidence: 0.48, lowConfidence: true, action: "revisar_propostas_pendentes", outcome: "proposal_created", executes: false }
    });
    assert.match(line?.text ?? "", /Fato determinístico/);
    assert.match(line?.text ?? "", /Decisão consultada · confiança 48% \(baixa\)/);
    assert.match(line?.text ?? "", /humano decide/);
    assert.doesNotMatch(line?.text ?? "", /jev|groq|gpt|modelo/i);
  });

test("sem consulta auditada, não inventa raciocínio", () => {
    const line = transparencyLineFromAudit({
      id: 10, event_type: "rubi.mother.wake", occurred_at: "2026-12-24T12:15:00Z",
      metadata: { outcome: "observed", executes: false }
    });
    assert.doesNotMatch(line?.text ?? "", /confiança/);
  });

test("proposta pendente diz aguardando humano", () => {
    assert.match(transparencyLineFromProposal({ id: "p1", status: "pending", requested_at: "2026-12-24T12:00:00Z" }).text, /aguardando decisão humana/);
  });

test("instância operacional exige validade futura e teto diário, uma por workspace", () => {
    const now = new Date("2026-12-24T00:00:00Z");
    assert.deepEqual(activeInstanceOrganizationIds([
      { organization_id: "a", status: "active", expires_at: "2027-03-23T00:00:00Z", daily_token_budget: 200000 },
      { organization_id: "a", status: "active", expires_at: null },
      { organization_id: "b", status: "active", expires_at: "2026-01-01T00:00:00Z" },
      { organization_id: "c", status: "revoked", expires_at: null }
    ], now), ["a"]);
  });

test("mescla ordena por tempo e deduplica", () => {
    const lines = mergeTransparencyLines([
      { id: "1", at: "2026-12-24T10:00:00Z", kind: "registro" as const, text: "a", layer: "Auditoria" as const, detail: [] },
      { id: "1", at: "2026-12-24T10:00:00Z", kind: "registro" as const, text: "a", layer: "Auditoria" as const, detail: [] },
      { id: "2", at: "2026-12-24T11:00:00Z", kind: "registro" as const, text: "b", layer: "Auditoria" as const, detail: [] }
    ]);
    assert.deepEqual(lines.map((l) => l.id), ["2", "1"]);
  });

test("rota: cliente só vê a própria instância, Central vê todas", () => {
    const route = readFileSync("app/api/rubi/transparency/route.ts", "utf8");
    assert.match(route, /isRsbuildOrganizationSlug/);
    assert.match(route, /scope: "workspace"/);
    assert.doesNotMatch(route, /provider|\.model/);
  });

test("linha abre a camada sintetizada do registro", () => {
    const line = transparencyLineFromProposal({ id: "p2", status: "pending", requested_at: "2026-12-24T12:00:00Z" });
    assert.equal(line.layer, "Proposta");
    assert.match(line.detail.map((d) => d.value).join(" "), /Memória Viva/);
    const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
    assert.match(hud, /setSelected/);
    assert.match(hud, /rubi-terminal-detail/);
  });

test("HUD pausa no hover e é recolhível", () => {
    const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
    assert.match(hud, /pausedRef/);
    assert.match(hud, /aria-expanded/);
    assert.doesNotMatch(hud, /scrollIntoView/);
  });
