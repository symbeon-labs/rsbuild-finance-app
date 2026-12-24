import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ALL_NAV_ITEMS } from "../app/types/workspace.js";
import {
  ASSISTANT_STATES,
  RUBI_EXPRESSIONS,
  RUBI_EXPRESSION_SPRITE_STATE,
  assistantAccessibleName,
  isRubiDockedInCentral,
  resolveAssistantState,
  resolveRubiExpression
} from "../lib/assistant-motion.js";

const root = process.cwd();

function source(path: string) {
  return readFileSync(join(root, path), "utf8");
}

test("Rubi tem os 18 estados legados e a prioridade madura do botão", () => {
  assert.equal(ASSISTANT_STATES.length, 18);
  assert.equal(resolveAssistantState({
    isFirstVisit: true,
    isNotificationsOpen: true,
    isMenuOpen: true,
    hasAttention: true,
    isEngaged: true
  }), "attention");
  assert.equal(resolveAssistantState({
    isFirstVisit: false,
    isNotificationsOpen: true,
    isMenuOpen: true,
    hasAttention: true,
    isEngaged: true
  }), "attention");
  assert.equal(resolveAssistantState({
    isFirstVisit: false,
    isNotificationsOpen: false,
    isMenuOpen: true,
    hasAttention: true,
    isEngaged: true
  }), "confident");
  assert.equal(resolveAssistantState({
    isFirstVisit: false,
    isNotificationsOpen: false,
    isMenuOpen: false,
    hasAttention: true,
    isEngaged: true
  }), "warning");
  assert.equal(resolveAssistantState({
    isFirstVisit: false,
    isNotificationsOpen: false,
    isMenuOpen: false,
    hasAttention: false,
    isEngaged: true
  }), "confident"); // hover/foco no botão: expressão propondo, viva
  assert.equal(resolveAssistantState({
    isFirstVisit: false,
    isNotificationsOpen: false,
    isMenuOpen: false,
    hasAttention: false,
    isEngaged: false
  }), "idle");
});

test("o nome acessível da Rubi inclui a contagem de avisos", () => {
  assert.equal(assistantAccessibleName(0), "Rubi, assistente RSBUILD");
  assert.equal(assistantAccessibleName(1), "Rubi, assistente RSBUILD, 1 aviso não lido");
  assert.equal(assistantAccessibleName(3), "Rubi, assistente RSBUILD, 3 avisos não lidos");
});

test("o item de menu da equipe se chama Notificações da Rubi", () => {
  const item = ALL_NAV_ITEMS.find((entry) => entry.id === "notificacoes");
  assert.equal(item?.label, "Notificações da Rubi");
  assert.doesNotMatch(item?.label ?? "", /\bpet\b|mascote/i);
});

test("a cópia visível não chama a Rubi de pet ou mascote", () => {
  const files = [
    "app/components/ai/ai-pet-button.tsx",
    "app/components/ai/pet-notifications-admin.tsx",
    "app/components/executive/holding-workspace-management-view.tsx",
    "app/dev/assistente/assistant-preview.tsx",
    "app/dev/assistente/page.tsx"
  ];
  const forbidden = /Notificações Pet|Notificações do Pet|Assistente RSBUILD"|assistente AI|mascote|\b[Pp]et\b/;
  for (const file of files) {
    const text = source(file)
      .replace(/pet_notifications/g, "")
      .replace(/pet-first-visit/g, "")
      .replace(/pet-sprite/g, "")
      .replace(/pet-notifications-admin/g, "");
    assert.doesNotMatch(text, forbidden, file);
  }
});

test("o movimento usa transform e opacity e respeita reduced-motion", () => {
  const css = source("app/components/ai/assistant-motion.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation: none !important/);
  assert.match(css, /@keyframes rs-rubi-breathe/);
  assert.match(css, /@keyframes rs-rubi-blink/);
  assert.match(css, /animation: rs-rubi-blink 3s linear infinite/);
  assert.match(css, /scaleY\(0\.1\)/);
  assert.match(css, /@keyframes rs-rubi-blink-lid/);
  assert.match(css, /@keyframes rs-rubi-blink-eyes/);
  assert.match(css, /@keyframes rs-rubi-pirouette/);
  assert.match(css, /@keyframes rs-rubi-glance/);
  assert.match(css, /rs-rubi-pirouette/);
  assert.match(css, /@keyframes rs-rubi-attention/);
  const sprite = source("app/components/ai/pet-sprite.tsx");
  assert.match(sprite, /#2E3036/);
  assert.match(sprite, /#17181B/);
  assert.match(sprite, /#B5583C/);
  assert.match(sprite, /#C2694A/);
  assert.match(sprite, /rs-rubi-eyes-joy/);
  assert.match(sprite, /rs-rubi-eyes-wide/);
  assert.match(sprite, /rs-rubi-eyes-x/);
  assert.match(sprite, /rs-rubi-glyph-spin/);
  assert.match(sprite, /rs-rubi-glyph-waves/);
  assert.match(sprite, /rs-rubi-glyph-code/);
  assert.match(sprite, /rs-rubi-eye-blink/);
  assert.match(sprite, /rs-rubi-lid/);
  // biblioteca original da Rubi: só padrões de olhos, sem boca/sobrancelha
  assert.doesNotMatch(sprite, /rs-rubi-brow|rs-rubi-mouth/);
  assert.match(css, /rs-rubi-halo-hot/);
  assert.match(css, /@keyframes rs-rubi-spin/);
  assert.match(css, /@keyframes rs-rubi-wave/);
  assert.match(css, /rs-rubi-force-blink \.rs-rubi-eye-blink/);
  const button = source("app/components/ai/ai-pet-button.tsx");
  assert.match(button, /window\.clearTimeout\(timeoutId\)/);
  assert.match(button, /if \(isNotificationsOpen\)/);
  assert.match(button, /rubi-notifications-panel/);
  assert.match(button, /rubi-actions-panel/);
  assert.doesNotMatch(button, /aria-haspopup=/);
  assert.doesNotMatch(css, /steps\(/);
  assert.doesNotMatch(css, /animation:[^;]*\b(width|height|left|top|margin)\b/);
});

test("uma Rubi só: flutuante recolhe nos palcos e volta fora deles", () => {
  assert.equal(isRubiDockedInCentral({ currentSection: "workspace" }), true);
  assert.equal(isRubiDockedInCentral({ currentSection: "torre-controle" }), false); // Torre é instrumento, botão volta
  assert.equal(isRubiDockedInCentral({ currentSection: "agentes" }), true);
  assert.equal(isRubiDockedInCentral({ currentSection: "conciliacao" }), false);
  // Nunca botão + palco ao mesmo tempo, nem com painel aberto:
  assert.equal(isRubiDockedInCentral({ currentSection: "workspace", isChannelOpen: true }), true);
  assert.equal(isRubiDockedInCentral({ currentSection: "torre-controle", isMenuOpen: true }), false);
  const button = source("app/components/ai/ai-pet-button.tsx");
  assert.match(button, /is-docked-central/);
  const css = source("app/components/ai/assistant-motion.css");
  assert.match(css, /\.rs-rubi-anchor\.is-docked-central/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  // chegada ao núcleo vive no CSS global, não em <style> inline
  assert.match(css, /rubi-arrive-central/);
});

test("Central usa a mesma Rubi do botão, sem personagem redesenhada nem peso extra", () => {
  const presence = source("app/components/ai/rubi-presence.tsx");
  const center = source("app/components/ai/rubi-command-center.tsx");
  const sprite = source("app/components/ai/pet-sprite.tsx");
  const motion = source("app/components/ai/assistant-motion.css");
  // identidade única: presença reutiliza o sprite do botão
  assert.match(presence, /RubiSprite/);
  assert.match(presence, /from "@\/app\/components\/ai\/pet-sprite"/);
  // sem olhos/silhueta próprios nem animações duplicadas na Central
  assert.doesNotMatch(presence, /rubi-eye|rubi-float|rubi-spin|rubi-pulse/);
  assert.doesNotMatch(presence + center, /<style>/);
  // performance: sem blur animado nem drop-shadow repintando
  assert.doesNotMatch(sprite, /feGaussianBlur/);
  assert.doesNotMatch(motion, /drop-shadow/);
  assert.doesNotMatch(center, /boxShadow|radial-gradient/);
  // pausa fora da tela/aba oculta
  assert.match(presence, /IntersectionObserver/);
  assert.match(motion, /is-paused/);
});

test("Central: HUD madura sem pentágono/teia, anéis finos, tilt e reduced-motion", () => {
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  // mesma Rubi de hoje: sem pentágono/teia/cristal novo redesenhando ela
  assert.doesNotMatch(presence, /rubi-pentagon|<polygon|rubi-circuit|rubi-crystal|rubi-facet/);
  // anéis orbitais HUD finos + núcleo negro do botão no centro
  assert.match(presence, /rubi-hud-ticks/);
  assert.match(presence, /rubi-hud-arc/);
  assert.match(presence, /#101012/);
  assert.match(presence, /RubiSprite/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  // sem arco-íris de gemas; anéis elípticos alinhados à órbita dos nós
  assert.doesNotMatch(center, /GEM_COLORS|#38bdf8|#a78bfa|#34d399|#fb7185/);
  assert.match(center, /rubi-hud-rings/);
  assert.match(center, /--rubi-tilt-y/);
  // órbita lenta, hover desacelera, nó ativo/foco pausa, celular não orbita
  assert.match(center, /orbitSpeedTarget\(\{ hasActiveNode: activeRef\.current !== null, stageHovered: hoverRef\.current, reducedMotion: reduced, variant \}\)/);
  assert.match(center, /window\.innerWidth <= 760/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.doesNotMatch(css, /rubi-pentagon|rubi-circuit|rubi-orbit-module|--gem/);
  assert.match(css, /\.rubi-hud-ring\.is-orbit \{[^}]*border: 1px solid rgba\(236, 225, 207, 0\.14\)/);
  // conexão neural limpa: linha fina tingida, ativa na cor do módulo
  assert.match(css, /\.rubi-neural-line \{[^}]*stroke-width: 1;/);
  assert.match(css, /\.rubi-neural-line\.is-active \{[^}]*stroke: var\(--node-color/);
  // núcleo grafite tingido pela cor do módulo, sem gradiente de gema
  assert.match(css, /\.rubi-node-core \{[^}]*color-mix\(in srgb, var\(--node-color/);
  // celular grade estática e reduced-motion parado
  assert.match(css, /@media \(max-width: 760px\) \{[\s\S]*?\.rubi-neural, \.rubi-hud-rings \{ display: none; \}/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[\s\S]*?\.rubi-presence, \.rubi-hud-ticks, \.rubi-hud-arc \{ animation: none; \}/);
});

test("menu da Rubi é grade de núcleos, não lista longa de texto", () => {
  const button = source("app/components/ai/ai-pet-button.tsx");
  const css = source("app/components/ai/assistant-motion.css");
  // grade de nós com rótulo curto; nome completo no aria-label
  assert.match(button, /rs-rubi-nodes/);
  assert.match(button, /data-rubi-node/);
  for (const label of ["Canal", "Guias", "Mapa", "Feedback", "Avisos"]) {
    assert.match(button, new RegExp(`rs-rubi-node-label">${label}<`));
  }
  assert.match(button, /"Auditar DRE gerencial": "Auditar DRE"/);
  assert.match(button, /aria-label="Canal Operacional"/);
  // sem subtítulos por item nem rodapé de texto
  assert.doesNotMatch(button, /Sua opinião ajuda|Conte-nos sua experiência|Skills, JEV/);
  // teclado: setas entre nós, foco visível, toque >= 44px, painel compacto
  assert.match(button, /ArrowDown/);
  assert.match(css, /\.rs-rubi-nodes \{[^}]*grid-template-columns: repeat\(3, 1fr\)/);
  assert.match(css, /\.rs-rubi-node \{[^}]*min-height: 84px/);
  assert.match(css, /\.rs-rubi-node:focus-visible/);
  assert.match(css, /\.rs-rubi-menu \{[^}]*width: min\(300px, calc\(100vw - 32px\)\)/);
  // identidade: núcleo negro da Rubi nos nós
  assert.match(css, /\.rs-rubi-node-core \{[^}]*#17181B/);
});

test("expressões canônicas: nove estados reais, uma régua em toda superfície", () => {
  assert.deepEqual([...RUBI_EXPRESSIONS], [
    "observando", "pensando", "propondo", "aguardando", "concluido", "alerta", "erro", "aprendendo", "sincronizando"
  ]);
  const base = {
    isFirstVisit: false, isNotificationsOpen: false, isMenuOpen: false,
    hasAttention: false, isEngaged: false
  };
  assert.equal(resolveRubiExpression(base), "observando");
  assert.equal(resolveRubiExpression({ ...base, isChannelOpen: true }), "pensando");
  assert.equal(resolveRubiExpression({ ...base, isMenuOpen: true }), "propondo");
  assert.equal(resolveRubiExpression({ ...base, isNotificationsOpen: true, isMenuOpen: true }), "aguardando");
  assert.equal(resolveRubiExpression({ ...base, hasAttention: true }), "alerta");
  assert.equal(resolveRubiExpression({ ...base, hasUrgentNotice: true, isNotificationsOpen: true }), "alerta");
  assert.equal(resolveRubiExpression({ ...base, isLearning: true }), "aprendendo");
  assert.equal(resolveRubiExpression({ ...base, isSyncing: true, isLearning: true }), "sincronizando");
  assert.equal(resolveRubiExpression({ ...base, isSyncing: true, hasUrgentNotice: true }), "alerta");
  // sprite legado acompanha a expressão, nunca o contrário
  assert.equal(RUBI_EXPRESSION_SPRITE_STATE.erro, "error");
  assert.equal(RUBI_EXPRESSION_SPRITE_STATE.concluido, "happy");

  const sprite = source("app/components/ai/pet-sprite.tsx");
  const presence = source("app/components/ai/rubi-presence.tsx");
  const button = source("app/components/ai/ai-pet-button.tsx");
  const css = source("app/components/ai/assistant-motion.css");
  // identidade contínua: botão, Central e menu usam o mesmo sprite+expressão
  assert.match(sprite, /data-expression=\{expression\}/);
  assert.match(presence, /expression=\{state\}/);
  assert.match(presence, /RUBI_EXPRESSION_SPRITE_STATE/);
  assert.match(button, /expression=\{rubiExpression\}/);
  assert.match(button, /<RubiSprite state=\{assistantState\} expression=\{rubiExpression\} size=\{42\} \/>/);
  assert.doesNotMatch(button, /rs-rubi-menu-eye/);
  // Central conhece alerta/erro/concluído na mesma paleta do HUD
  assert.match(css, /\.rubi-presence\.is-alerta \.rubi-hud-arc/);
  assert.match(css, /\.rubi-presence\.is-erro \.rubi-hud-arc/);
  assert.match(css, /\.rubi-presence\.is-concluido \.rubi-hud-arc/);
  // madura: expressão canônica apaga glifo infantil e pirueta
  assert.match(css, /\.rs-rubi\[data-expression\] \.rs-rubi-pirouette \{ animation: none/);
  assert.match(css, /\.rs-rubi\[data-expression\] \.rs-rubi-glyph \{ opacity: 0; \}/);
  assert.match(css, /data-expression="erro"\] \.rs-rubi-eyes-flat/);
  assert.match(css, /data-expression="aguardando"\] \.rs-rubi-halo/);
  assert.match(css, /data-expression="pensando"\] \.rs-rubi-glyph-dots/);
  // fluidez spring + reduced-motion na camada de expressão
  assert.match(css, /cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(css, /Reduz sem matar: piscar, olhar e respiração sobrevivem mais lentos/);
  assert.match(css, /data-expression\] \.rs-rubi-bar-fill,[\s\S]*?animation-duration: 9s !important/);
});

test("biblioteca original de expressões: só olhos, sem boca/sobrancelha, cor fora do palco", () => {
  const sprite = readFileSync("app/components/ai/pet-sprite.tsx", "utf8");
  assert.doesNotMatch(sprite, /rs-rubi-brow|rs-rubi-mouth/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.doesNotMatch(css, /\.rs-rubi-brow|\.rs-rubi-mouth/);
  // padrões originais do sprite por estado
  assert.match(css, /data-expression="observando"\] \.rs-rubi-eyes-open/);
  assert.match(css, /data-expression="pensando"\] \.rs-rubi-eyes-open/);
  assert.match(css, /data-expression="propondo"\] \.rs-rubi-eyes-open/);
  assert.match(css, /data-expression="aguardando"\] \.rs-rubi-eyes-open/);
  assert.match(css, /data-expression="concluido"\] \.rs-rubi-eyes-joy/);
  assert.match(css, /data-expression="alerta"\] \.rs-rubi-eyes-wide/);
  assert.match(css, /data-expression="erro"\] \.rs-rubi-eyes-flat/);
  // biblioteca NÚKO adaptada: barra de aprendizado e scan de sincronização, só olhos
  assert.match(css, /data-expression="aprendendo"\] \.rs-rubi-eyes-bar/);
  assert.match(css, /data-expression="sincronizando"\] \.rs-rubi-eyes-scan/);
  assert.match(css, /data-expression="pensando"\] \.rs-rubi-eye-l \.rs-rubi-eye-scale/);
  assert.match(sprite, /rs-rubi-eyes-bar/);
  assert.match(sprite, /rs-rubi-eyes-scan/);
  const motion = readFileSync("lib/assistant-motion.ts", "utf8");
  assert.match(motion, /RUBI_EXPRESSION_NUKO_SOURCE/);
  assert.match(motion, /aprendendo: "aprendendo"/);
  assert.match(motion, /sincronizando: "computando"/);
  // reduced-motion: piscar não acende joy+open juntos (carinha errada)
  assert.doesNotMatch(css, /\[data-expression\] \.rs-rubi-eyes-joy,\s*\.rs-rubi\[data-expression\] \.rs-rubi-eyes-open \{ animation: rs-rubi-blink-eyes/);
  assert.match(css, /\[data-expression="concluido"\] \.rs-rubi-eyes-joy \{ animation: rs-rubi-blink-eyes 5\.2s linear infinite !important/);
  // núcleos legíveis: ícone creme com contraste e rótulo claro
  assert.match(css, /\.rubi-node-core \{[^}]*color: #F7F0E2/);
  assert.match(css, /\.rubi-node-label \{ color: #F3EAD9/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /rubi-command-input/);
  assert.match(center, /event\.key === "\/"/);
  assert.match(center, /ArrowRight/);
  assert.match(center, /suggestions\[0\]\?\.onClick\(\)/);
  // seletor de cor discreto no canto, painel recolhido — nada de bolinhas no palco
  assert.match(center, /rubi-color-control/);
  assert.match(center, /colorPanelOpen &&/);
  assert.match(center, /title="Cor da Rubi"/);
  assert.doesNotMatch(center, /<div className="rubi-color-picker" aria-label="Cor da Rubi">\s*\{RUBI_COLOR_PRESETS/);
});

test("mesma expressão no botão, menu, Central e canal", () => {
  const button = readFileSync("app/components/ai/ai-pet-button.tsx", "utf8");
  assert.match(button, /resolveRubiExpression\(presenceInput\)/);
  assert.match(button, /<RubiFaceButton[\s\S]*?expression=\{rubiExpression\}/);
  assert.match(button, /<RubiSprite state=\{assistantState\} expression=\{rubiExpression\}/);
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  assert.match(presence, /expression=\{state\}/);
  const drawer = readFileSync("app/components/ai/rubi-channel-drawer.tsx", "utf8");
  assert.match(drawer, /<RubiPresence state=\{expression\}/);
  const motion = readFileSync("lib/assistant-motion.ts", "utf8");
  assert.match(motion, /presence\.isEngaged\) return "propondo"/);
});

test("teia de transmissão em repouso, órbita afastada e HUD de mira discreta", () => {
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-neural-line \{ opacity: \.2; stroke-width: \.8; \}/);
  assert.match(css, /\.rubi-neural-line\.is-active \{ opacity: \.95/);
  assert.match(css, /rubi-node-brackets/);
  assert.match(css, /rubi-hud-scan/);
  const orbit = readFileSync("lib/rubi-orbit.ts", "utf8");
  assert.match(orbit, /radiusX: 330/);
  assert.match(orbit, /radiusY: 168/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /rubi-node-brackets/);
  assert.match(center, /pendingFlowRef/);
});

test("Decisão propõe expressão com confiança; fato tem precedência e nada finge execução", async () => {
  const { resolveExpressionWithDecision, expressionForDecisionAction } = await import("../lib/rubi-expression-decision");
  // confiança suficiente + contexto livre: Decisão escolhe
  const chosen = resolveExpressionWithDecision({
    deterministic: "observando",
    proposal: { expression: "propondo", confidence: 0.82, reason: "fila acionável" }
  });
  assert.equal(chosen.expression, "propondo");
  assert.equal(chosen.source, "decisao");
  assert.equal(chosen.memoryRecord.executes, false);
  assert.equal(chosen.memoryRecord.rulePromotion, "revisao_humana_obrigatoria");
  // confiança baixa: fato manda
  assert.equal(resolveExpressionWithDecision({
    deterministic: "observando",
    proposal: { expression: "propondo", confidence: 0.48, reason: "incerto" }
  }).expression, "observando");
  // fato urgente/sincronizando nunca é sobreposto
  assert.equal(resolveExpressionWithDecision({
    deterministic: "sincronizando",
    proposal: { expression: "propondo", confidence: 0.95, reason: "x" }
  }).expression, "sincronizando");
  assert.equal(resolveExpressionWithDecision({
    deterministic: "aguardando",
    proposal: { expression: "observando", confidence: 0.95, reason: "x" }
  }).expression, "aguardando");
  // Decisão não inventa conclusão/erro/aprendizado
  for (const expression of ["concluido", "erro", "aprendendo", "sincronizando"] as const) {
    assert.equal(resolveExpressionWithDecision({
      deterministic: "observando",
      proposal: { expression, confidence: 0.99, reason: "x" }
    }).expression, "observando");
  }
  assert.equal(expressionForDecisionAction("revisar_propostas_pendentes"), "propondo");
  assert.equal(expressionForDecisionAction("revisar_ambiguos"), "alerta");
  assert.equal(expressionForDecisionAction("desconhecida"), null);
  // cliente vê só função Decisão: nenhum provedor/modelo na camada
  const layer = readFileSync("lib/rubi-expression-decision.ts", "utf8");
  assert.doesNotMatch(layer, /jev-1|gpt-oss|groq/i);
});

test("torre: centro é núcleo cerebral/instrumento, sem corpo da Rubi", () => {
  const center = source("app/components/ai/rubi-command-center.tsx");
  assert.match(center, /torre-brain-nucleus/);
  assert.match(center, /variant === "torre" \? \(/);
  const torre = source("app/components/executive/torre-controle/rubi-torre.tsx");
  assert.match(torre, /CÉREBRO DA OPERAÇÃO/);
  assert.doesNotMatch(torre, /RUBI · TORRE/);
});
