import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildContextualWorkspaceMap, buildLocalRubiAssistReply, resolveContextualSkills } from "../lib/rubi-context";

const TECHNICAL_NAME = /\b(jev|groq|gemini|openrouter|typesafe|gpt-oss|llm)\b/i;

test("cliente vê função, não fornecedor/modelo, no drawer e botão", () => {
  for (const file of [
    "app/components/ai/rubi-channel-drawer.tsx",
    "app/components/ai/ai-pet-button.tsx"
  ]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), TECHNICAL_NAME, file);
  }
});

test("skills, mapa e resposta local expõem só rótulos funcionais", () => {
  const context = {
    organizationSlug: "rsbuild",
    companyName: "RSBUILD",
    currentSection: "agentes" as const,
    userEmail: "neo.sh1w4@gmail.com"
  };
  const visibleSkills = resolveContextualSkills(context).map(({ title, subtitle, statusLabel, promptTemplate }) => ({
    title, subtitle, statusLabel, promptTemplate
  }));
  const visible = JSON.stringify({
    visibleSkills,
    map: buildContextualWorkspaceMap(context),
    reply: buildLocalRubiAssistReply("Quais inteligências estão conectadas?", context).reply
  });
  assert.doesNotMatch(visible, TECHNICAL_NAME);
  assert.doesNotMatch(visible, /intelligence_registry/i);
});

test("status da Rubi para cliente não expõe provider/model/vendor", () => {
  const route = readFileSync("app/api/rubi/assist/route.ts", "utf8");
  assert.match(route, /intelligenceConnected/);
  assert.match(route, /decisionConfigured/);
  assert.doesNotMatch(route, /configuredProvider|configuredModel|freeLlmConnected|supportedProviders|jevReady|knownTools/);
  assert.doesNotMatch(route, /provider: turn\.provider|model: turn\.model|vendor:/);
});

test("Central de Neurônios não nomeia fornecedor e pulso é honesto", () => {
  const ui = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  const central = ui.slice(ui.indexOf("Central de Neurônios"), ui.indexOf('id="agents-brain"'));
  assert.doesNotMatch(central, TECHNICAL_NAME);
  assert.match(central, /Consultar decisão/);
  assert.match(central, /honestMotion/);

  const stage = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(stage, /particleFlow\(\{[\s\S]*reasoning: reasoningRef\.current/);
  // hover só acompanha com o olhar; nunca finge pensamento
  assert.doesNotMatch(stage, /activeNode !== null \? "pensando"/);
  assert.match(stage, /gaze=\{gaze\}/);
});

test("canal da Rubi fala a linguagem da Central, sem parede de texto", () => {
  const drawer = readFileSync("app/components/ai/rubi-channel-drawer.tsx", "utf8");
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  // mesma Rubi, expressão por estado real
  assert.match(drawer, /<RubiPresence state=\{expression\}/);
  assert.match(drawer, /busy \? "pensando" : hasPendingProposal \? "aguardando" : "observando"/);
  // estado por função dito uma vez, sem repetir "não configurada"
  assert.doesNotMatch(drawer, /Inteligência não configurada/);
  assert.doesNotMatch(drawer, /IA não configurada/);
  assert.match(drawer, /Contexto local ativo · Decisão e Conversa ainda não ligadas neste workspace/);
  // conversa primeiro, capacidades como chips/núcleos com ícone
  assert.ok(drawer.indexOf("rubi-channel-thread") < drawer.indexOf("rubi-channel-skills"));
  assert.match(drawer, /rubi-channel-chip-core/);
  assert.match(drawer, /<RsbuildIcon name=\{skillIcon\(skill\)\}/);
  assert.doesNotMatch(drawer, /Capacidades deste Workspace/);
  assert.doesNotMatch(drawer, /Canal Contextual \(/);
  // palco escuro maduro, alvo de toque e celular
  assert.ok(css.includes("linear-gradient(180deg, #161315"), "canal escuro");
  assert.ok(css.includes("linear-gradient(180deg, #161315"), "canal escuro");
  assert.ok(css.includes("linear-gradient(180deg, #161315"), "canal escuro");
  assert.ok(css.includes("linear-gradient(180deg, #161315"), "canal escuro");
});

test("nomenclatura visível: Rubi Central e Rubi do Workspace, nunca mãe/filhos", () => {
  const visibleFiles = [
    "app/components/admin/agents-governance-view.tsx",
    "app/components/admin/intelligence-governance-panel.tsx",
    "app/workspaces/control-tower-workspace.tsx",
    "lib/agent-layer.ts",
    "lib/child-memory.ts",
    "lib/rubi-reasoning-chain.ts",
    "lib/rubi-execution/mother-proposal.ts"
  ];
  for (const file of visibleFiles) {
    const source = readFileSync(file, "utf8");
    // strings entre aspas/template com mãe/filho/filha = texto visível
    for (const match of source.matchAll(/"([^"\n]*)"|`([^`\n]*)`/g)) {
      const text = match[1] ?? match[2] ?? "";
      if (/^[a-z0-9_]+$/.test(text)) continue; // identificador técnico, não texto visível
      assert.doesNotMatch(text, /mãe|filho|filha/i, `${file}: "${text}"`);
    }
  }
  const chain = readFileSync("lib/rubi-reasoning-chain.ts", "utf8");
  assert.match(chain, /Rubi Central ativa/);
  assert.match(chain, /Rubis de workspace operando/);
});


test("canal do cliente QA é o RubiChannelDrawer escuro, conversa primeiro", () => {
  const button = readFileSync("app/components/ai/ai-pet-button.tsx", "utf8");
  assert.match(button, /<RubiChannelDrawer/);
  const drawer = readFileSync("app/components/ai/rubi-channel-drawer.tsx", "utf8");
  assert.doesNotMatch(drawer, /Inteligência não configurada/);
  assert.equal((drawer.match(/Contexto local ativo/g) ?? []).length, 1, "estado dito uma vez");
  assert.ok(drawer.indexOf("rubi-channel-thread") < drawer.indexOf("rubi-channel-skills"), "conversa antes dos chips");
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.ok(css.includes("linear-gradient(180deg, #161315"), "canal escuro");
});
