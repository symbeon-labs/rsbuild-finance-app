import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { RUBI_ORBIT, RUBI_ORBIT_SPEED, fitOrbitRadius, orbitDepth, orbitPoint, orbitSpeedTarget, pulsePoint } from "../lib/rubi-orbit";

test("nós distribuem em elipse ao redor do centro e orbitam com o ângulo", () => {
  const top = orbitPoint(0, 6, 0, 292, 196);
  assert.ok(Math.abs(top.x) < 0.001 && top.y === -196);
  const moved = orbitPoint(0, 6, 60, 292, 196);
  const next = orbitPoint(1, 6, 0, 292, 196);
  assert.ok(Math.abs(moved.x - next.x) < 0.001 && Math.abs(moved.y - next.y) < 0.001);
});

test("pulso viaja do centro ao nó sem passar do alvo", () => {
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 0), { x: 0, y: 0 });
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 0.5), { x: 50, y: -25 });
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 2), { x: 100, y: -50 });
});

test("órbita pausa no foco, celular estático e reduced-motion lento, nunca parado", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(source, /orbitSpeedTarget\(\{ hasActiveNode: activeRef\.current !== null/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /window\.innerWidth <= 760/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-orbit-node \{ position: static; transform: none !important; \}/);
  assert.match(css, /\.rubi-neural-pulse \{ display: none; \}/);
});

test("núcleos têm cor própria, hover acende e órbita gira sem interação", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  // identidade cromática por módulo, nas duas Centrais sem repetir cor na chamada
  for (const label of ["Documentos", "Conciliar", "Finanças", "Precificação", "Governança", "Empresas", "Notificações"]) {
    assert.match(source, new RegExp(`"?${label}"?: "#[0-9a-f]{6}"`));
  }
  assert.match(source, /"--node-color": moduleColor\(mod\)/);
  assert.match(source, /fill=\{moduleColor\(mod\)\}/);
  // sem interação gira; hover desacelera; ativo pausa, com velocidade suavizada
  assert.match(source, /stageHovered: hoverRef\.current, reducedMotion: reduced, variant \}\)/);
  assert.match(source, /speed \+= \(target - speed\)/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-node-btn:hover \.rubi-node-core[^{]*\{[^}]*var\(--node-color/);
  assert.match(css, /\.rubi-neural-line\.is-active \{ stroke: var\(--node-color/);
  assert.match(css, /has-active-node \.rubi-node-btn:not\(\.is-active\)/);
});

test("nenhum núcleo corta o painel em nenhum ângulo, largura ou altura", () => {
  for (const width of [620, 800, 1200]) {
    for (const height of [RUBI_ORBIT.stageHeight, 430, 520]) {
      const { cx, cy, rx, ry } = fitOrbitRadius(width, height);
      for (const count of [5, 6]) {
        for (let angle = 0; angle < 360; angle += 5) {
          for (let i = 0; i < count; i++) {
            const point = orbitPoint(i, count, angle, rx, ry);
            assert.ok(cx + point.x - RUBI_ORBIT.clearanceX >= 0, `esquerda ${width}x${height}`);
            assert.ok(cx + point.x + RUBI_ORBIT.clearanceX <= width, `direita ${width}x${height}`);
            assert.ok(cy + point.y - RUBI_ORBIT.clearanceY >= 0, `topo ${width}x${height} angulo ${angle}`);
            assert.ok(cy + point.y + RUBI_ORBIT.clearanceY <= height, `base ${width}x${height} angulo ${angle}`);
          }
        }
      }
    }
  }
  // altura do palco no CSS é a mesma régua da geometria
  const fluidez = readFileSync("app/fluidez.css", "utf8");
  assert.ok(fluidez.includes(`.rubi-orbit-stage { height: ${RUBI_ORBIT.stageHeight}px; }`));
});

test("raciocínio honesto intensifica pulsos, anel e olhos só em pensando/propondo", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(source, /effectiveState === "pensando" \|\| effectiveState === "propondo"/);
  // partículas nos dois sentidos pela régua de estado real: repouso é
  // presença sutil, raciocínio/pendência/foco intensificam
  assert.match(source, /particleFlow\(\{/);
  assert.match(source, /reasoning: reasoningRef\.current/);
  assert.match(source, /is-reasoning/);
  assert.match(source, /particleRefs/);
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  assert.match(presence, /is-\$\{state\}/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-presence\.is-pensando \.rubi-hud-arc/);
  assert.match(css, /\.rubi-command-center\.is-reasoning \.rubi-neural-line/);
  assert.match(css, /is-tip-below/);
});

test("órbita viva: cruzeiro visível, hover desacelera, ativo pausa", () => {
  assert.equal(orbitSpeedTarget({ hasActiveNode: false, stageHovered: false }), RUBI_ORBIT_SPEED.cruise);
  assert.ok(RUBI_ORBIT_SPEED.cruise >= 8 && RUBI_ORBIT_SPEED.cruise <= 12, "volta elegante, não carrossel");
  assert.ok(orbitSpeedTarget({ hasActiveNode: false, stageHovered: true }) < RUBI_ORBIT_SPEED.cruise);
  assert.equal(orbitSpeedTarget({ hasActiveNode: true, stageHovered: true }), 0);
  const reduced = orbitSpeedTarget({ hasActiveNode: false, stageHovered: false, reducedMotion: true });
  assert.ok(reduced > 0 && reduced < RUBI_ORBIT_SPEED.cruise, "reduced-motion gira devagar, não congela");
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /Reduced-motion reduz, não mata/);
  assert.match(css, /\.rs-rubi-eye-blink \{ animation: rs-rubi-blink 5\.2s linear infinite !important; \}/);
});

test("profundidade coerente em toda a volta: atrás menor/opaco/atrás dela, frente maior/sólido", () => {
  const back = orbitDepth({ y: -168 }, 168);
  const front = orbitDepth({ y: 168 }, 168);
  const side = orbitDepth({ y: 0 }, 168);
  assert.ok(back.scale < side.scale && side.scale < front.scale);
  assert.ok(back.opacity >= 0.75 && back.opacity < front.opacity && front.opacity === 1, "atrás recua sem apagar");
  assert.equal(back.behind, true);
  assert.ok(back.zIndex < 3, "atrás da Rubi (z 3) ao cruzar");
  assert.ok(front.zIndex > 3, "na frente do aro ao cruzar");
  for (let angle = 0; angle < 360; angle += 10) {
    const point = orbitPoint(0, 6, angle, 292, 168);
    const depth = orbitDepth(point, 168);
    assert.equal(depth.behind, point.y < -168 * 0.2);
  }
});

test("Rubi centrada do jeito certo e olhar acompanha sem fingir pensamento", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.doesNotMatch(source, /rubi-platform/);
  assert.match(source, /size=\{232\} gaze=\{gaze\}/);
  assert.match(source, /activeNode !== null && state === "observando" \? "propondo"/);
  assert.doesNotMatch(source, /activeNode !== null \? "pensando"/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-orbit-stage \.rubi-center \{[^}]*left: 50%; top: 50%;[^}]*translate\(-50%, -50%\)/);
  assert.match(css, /\.rubi-presence \.rs-rubi \{[^}]*width: 86% !important/);
  assert.match(css, /--rubi-gaze-x/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[\s\S]*?\.rubi-presence-core \{ transition: none; transform: none; \}/);
});


test("regressão pós-#388: re-render do pai não reinicia a órbita nem volta à teia", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  // ângulo/velocidade persistem em refs e o efeito não depende da
  // identidade do array de módulos (recriado a cada render do pai)
  assert.match(source, /const angleRef = useRef\(24\)/);
  assert.match(source, /const speedRef = useRef\(0\)/);
  assert.match(source, /\}, \[modules\.length, honestMotion, variant\]\);/);
  assert.doesNotMatch(source, /\}, \[modules, honestMotion\]\);/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  // linhas só no foco; uma elipse só; concluído de olhos abertos
  assert.match(css, /\.rubi-neural-line \{ opacity: \.2; stroke-width: \.8; \}/);
  assert.match(css, /\.rubi-hud-ring\.is-inner \{ display: none; \}/);
  assert.match(css, /\[data-expression="concluido"\] \.rs-rubi-eyes-joy \{ opacity: 1;/);
  assert.ok(RUBI_ORBIT_SPEED.cruise >= 12, "cruzeiro legível, não sensação estática");
  assert.ok(RUBI_ORBIT_SPEED.hover >= 4, "hover desacelera sem congelar");
});

test("Central consome a Rubi original do histórico, sem recriar personagem", () => {
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  const button = readFileSync("app/components/ai/ai-pet-button.tsx", "utf8");
  const gallery = readFileSync("app/dev/assistente/assistant-preview.tsx", "utf8");
  const layout = readFileSync("app/layout.tsx", "utf8");
  // Mesma fonte de verdade nas três superfícies: pet-sprite + assistant-motion.
  for (const source of [presence, button, gallery]) {
    assert.match(source, /from "@\/app\/components\/ai\/pet-sprite"/);
    assert.match(source, /RubiSprite/);
  }
  assert.match(presence, /RUBI_EXPRESSION_SPRITE_STATE\[state\]/);
  assert.match(gallery, /RUBI_EXPRESSION_SPRITE_STATE\[item\]/);
  assert.match(layout, /components\/ai\/assistant-motion\.css/);
  // Nenhum rosto paralelo na Central: sem boca/sobrancelha inventadas.
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  for (const source of [presence, center]) {
    assert.doesNotMatch(source, /rs-rubi-(brow|mouth)|sobrancelha|boca/i);
  }
});

test("Rubi original pura na Central: sem camada de cristal", () => {
  const sprite = readFileSync("app/components/ai/pet-sprite.tsx", "utf8");
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  for (const source of [sprite, presence, css]) {
    assert.doesNotMatch(source, /crystal|rs-rubi-crystal/);
  }
  assert.match(presence, /size=\{spriteSize\} \/>/);
});

test("Torre observa: órbita lenta, sentido contrário e elipse achatada", async () => {
  const { RUBI_STAGE_PROFILES } = await import("../lib/rubi-orbit");
  assert.ok(RUBI_STAGE_PROFILES.torre.cruise < 0, "Torre gira ao contrário da Central");
  assert.ok(Math.abs(RUBI_STAGE_PROFILES.torre.cruise) < RUBI_STAGE_PROFILES.central.cruise);
  assert.ok(RUBI_STAGE_PROFILES.torre.radiusY < RUBI_STAGE_PROFILES.central.radiusY);
  assert.equal(orbitSpeedTarget({ hasActiveNode: false, stageHovered: false, variant: "torre" }), RUBI_STAGE_PROFILES.torre.cruise);
  assert.equal(orbitSpeedTarget({ hasActiveNode: true, stageHovered: false, variant: "torre" }), 0);
  const torre = fitOrbitRadius(1200, 510, "torre");
  const central = fitOrbitRadius(1200, 510, "central");
  assert.ok(torre.ry < central.ry);
  // Correção de escopo 29/12: Torre do cliente sem palco/orbital; o perfil
  // orbital segue só para a Central RSBUILD.
  const torreView = readFileSync("app/components/executive/torre-controle/rubi-torre.tsx", "utf8");
  assert.doesNotMatch(torreView, /RubiCommandCenter|variant="torre"/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /rubi-torre-scan/);
  assert.match(center, /observation: variant === "torre"/);
});
