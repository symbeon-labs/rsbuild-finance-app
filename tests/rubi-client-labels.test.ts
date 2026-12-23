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
  assert.match(stage, /honestMotion && !reasoning/);
  assert.match(stage, /!honestMotion && activeNode !== null/);
});
