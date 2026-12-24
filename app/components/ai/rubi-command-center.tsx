"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";
import { RUBI_STAGE_PROFILES, fitOrbitRadius, orbitDepth, orbitPoint, orbitSpeedTarget, type RubiStageVariant } from "@/lib/rubi-orbit";
import { RUBI_PARTICLE_MAX, particleFlow, particlePoint, type ParticleDirection } from "@/lib/rubi-particle-flow";
import type { ReasoningChain } from "@/lib/rubi-reasoning-chain";
import { RUBI_COLOR_PRESETS, RUBI_DEFAULT_COLOR, applyRubiColor, hasRubiColorChoice, resetRubiColor, syncRubiColor } from "@/lib/rubi-color";
import { RubiTransparencyHud } from "@/app/components/ai/rubi-transparency-hud";
import { playNodeTone, readRubiSound, unlockRubiSound, writeRubiSound } from "@/lib/rubi-sound";

export type RubiOrbitModule = {
  label: string;
  hint?: string;
  icon?: RsbuildIconName;
  badge?: number;
  /** Estado curto e real sob o rótulo (contagem ou situação). */
  status?: string;
  /** Cor de identidade do núcleo (sóbria); padrão vem do mapa por módulo. */
  color?: string;
  /** Último evento real do módulo (ISO/ms): acende o fluxo dele para a Rubi. */
  recentEventAt?: string | number;
  onClick: () => void;
};

/** Identidade cromática sóbria por módulo: cor própria sem virar arco-íris.
 *  Em repouso aparece tingida; no hover/foco o núcleo acende na cor cheia. */
const MODULE_COLORS: Record<string, string> = {
  Documentos: "#7fa3c0",
  Conciliar: "#d98a68",
  "Finanças": "#d9a441",
  "Precificação": "#a58ac2",
  "Logística": "#8ab08a",
  "Governança": "#6fb3a6",
  Empresas: "#c98a5a",
  Auditoria: "#8f9bb3",
  Sandbox: "#7fb3b0",
  "Notificações": "#d97a7a",
  Feedback: "#b3a67f",
  "Decisão": "#d98a68",
  Conversa: "#7fa3c0",
  "Concessões": "#6fb3a6",
  Propostas: "#d9a441",
};

function moduleColor(mod: RubiOrbitModule) {
  return mod.color ?? MODULE_COLORS[mod.label] ?? "#d98a68";
}

type Props = {
  eyebrow: string;
  line: string;
  state?: RubiPresenceState;
  primaryLabel: string;
  primaryDisabled?: boolean;
  onPrimary: () => void;
  /** Ação secundária discreta (ex.: conversa) ao lado da principal contextual. */
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** Resultado curto no palco, abaixo da ação principal. */
  result?: ReactNode;
  /** Cadeia Fato → Decisão → Proposta → Humano, só de estado real. */
  reasoningChain?: ReasoningChain | null;
  /** Esqueleto da cadeia enquanto o estado real carrega: sem salto. */
  reasoningChainLoading?: boolean;
  /** Pulso e estado de pensamento só durante trabalho real. */
  honestMotion?: boolean;
  ariaLabel?: string;
  onCenterClick?: () => void;
  centerLabel?: string;
  modules: RubiOrbitModule[];
  /** Chave do workspace para persistir a cor da Rubi. */
  workspaceKey?: string;
  /** UUID do workspace: liga terminal de transparência e instâncias. */
  organizationId?: string;
  /** Palco: Central comanda; Torre observa (órbita lenta contrária + varredura). */
  variant?: RubiStageVariant;
};


/**
 * Central de comandos: Rubi no núcleo negro central, módulos orbitando
 * ao redor dela sobre anéis HUD finos, cada núcleo com cor própria sóbria
 * e conexão neural limpa na cor do módulo. Sem interação os núcleos
 * giram; hover na Central desacelera e hover/foco num núcleo acende
 * núcleo + conexão + pulso na cor dele, com os demais recuando.
 * Teia fina de transmissão entre Rubi e núcleos, HUD madura sem brilho infantil.
 * Foco/nó ativo pausa (alvo não foge do teclado),
 * celular vira grade estática e reduced-motion fica parado.
 * Posições via refs + transform, sem re-render por frame.
 */
export function RubiCommandCenter({ eyebrow, line, state = "observando", primaryLabel, primaryDisabled = false, onPrimary, secondaryLabel, onSecondary, result, reasoningChain = null, reasoningChainLoading = false, honestMotion = false, ariaLabel = "Central de comandos da Rubi", onCenterClick, centerLabel = "Abrir painel da Rubi", modules, workspaceKey = "default", organizationId, variant = "central" }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lineRefs = useRef<Array<SVGLineElement | null>>([]);
  // Partículas Rubi ⇄ módulo: dois sentidos, pistas separadas.
  const particleRefs = useRef<Record<ParticleDirection, Array<Array<SVGCircleElement | null>>>>({ outbound: [], inbound: [] });
  // Rajada só de mudança real observada: badge subiu ou estado virou
  // pensando/alerta. Timestamp por módulo, consumido pelo tick.
  const burstRef = useRef<Array<number>>([]);
  // Torre: varredura de eventos — o foco de escaneamento passa de área
  // em área em ritmo de instrumento; área com pendência real acende ao
  // ser varrida e o olhar dela acompanha. Sem evento inventado.
  const scanRef = useRef(-1);
  const prevFlowRef = useRef<{ badges: number[]; state: string }>({ badges: [], state: "" });
  const [activeNode, setActiveNode] = useState<number | null>(null);
  const activeRef = useRef<number | null>(null);
  const hoverRef = useRef(false);
  activeRef.current = activeNode;
  // Expressão contextual: base vem do estado real; hover/foco num núcleo
  // é engajamento real com aquele módulo (propondo olhar/caminho), e o
  // clique no centro reconhece a interação com "concluido" transitório
  // (~1,1s) antes de voltar à base. Nunca finge execução da operação.
  const [ackUntil, setAckUntil] = useState(0);
  const [ackTick, setAckTick] = useState(0);
  useEffect(() => {
    if (!ackUntil) return;
    const t = setTimeout(() => setAckTick((v) => v + 1), Math.max(0, ackUntil - Date.now()));
    return () => clearTimeout(t);
  }, [ackUntil]);
  void ackTick;
  const effectiveState: RubiPresenceState =
    ackUntil > Date.now() ? "concluido"
    : activeNode !== null && state === "observando" ? "propondo"
    : state;
  // Ângulo/velocidade vivem em refs: o pai recria o array de módulos a
  // cada render e isso NÃO pode reiniciar a órbita no ângulo cardinal
  // (regressão pós-#388: palco parado em posições de relógio).
  const angleRef = useRef(24);
  const speedRef = useRef(0);
  const modulesRef = useRef(modules);
  modulesRef.current = modules;
  const [gaze, setGaze] = useState<{ x: number; y: number } | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => { setSoundOn(readRubiSound()); }, []);
  const soundRef = useRef(true);
  soundRef.current = soundOn;
  // Arrasto do aro: delta acumulado + inércia, consumidos pelo tick.
  const dragRef = useRef({ active: false, moved: false, suppressClick: false, lastX: 0, velocity: 0, lastTime: 0, startX: 0, startY: 0 });
  // Aplica o giro na hora do gesto (sem depender do tick): se o loop
  // estiver pausado, puxar o aro ainda gira na mão do usuário.
  const applyAngleRef = useRef<((delta: number) => void) | null>(null);
  const focusNode = (i: number | null) => {
    if (i !== null && activeRef.current !== i) playNodeTone(i, soundRef.current);
    setActiveNode(i);
    if (i === null) { setGaze(null); return; }
    const point = orbitPoint(i, modules.length, angleRef.current, 1, 1);
    setGaze({ x: Math.max(-1, Math.min(1, point.x)), y: Math.max(-1, Math.min(1, point.y)) });
  };
  const isReasoning = effectiveState === "pensando" || effectiveState === "propondo";
  const hasPendingFlow = isReasoning || effectiveState === "aguardando" || effectiveState === "alerta";
  const reasoningRef = useRef(false);
  reasoningRef.current = isReasoning;
  const pendingFlowRef = useRef(false);
  pendingFlowRef.current = hasPendingFlow;
  useEffect(() => {
    const prev = prevFlowRef.current;
    const now = performance.now();
    modules.forEach((mod, i) => {
      const badge = mod.badge ?? 0;
      if (prev.badges.length && badge > (prev.badges[i] ?? 0)) burstRef.current[i] = now;
    });
    if (prev.state && prev.state !== effectiveState && (isReasoning || effectiveState === "alerta")) {
      modules.forEach((_, i) => { burstRef.current[i] = now; });
    }
    prevFlowRef.current = { badges: modules.map((mod) => mod.badge ?? 0), state: effectiveState };
  }, [modules, effectiveState, isReasoning]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    let raf = 0;
    let angle = angleRef.current;
    let speed = speedRef.current;
    let last = performance.now();
    let visible = true;
    let running = false;
    // Rect do palco em cache (ResizeObserver): medir layout a cada
    // frame era repaint forçado e a animação travava.
    let stageRect = stage.getBoundingClientRect();
    let lastPaint = 0;

    // Posiciona nós, conexões e pulsos com o raio derivado do palco real
    // (fitOrbitRadius): núcleo inteiro dentro do painel em qualquer ângulo,
    // largura ou altura — inclusive parado (reduced-motion) e no resize.
    const position = (now: number, animatePulses: boolean) => {
      const rect = stageRect;
      const { cx, cy, rx, ry } = fitOrbitRadius(rect.width, rect.height, variant);
      const scanIndex = variant === "torre" && modulesRef.current.length
        ? Math.floor(now / 2800) % modulesRef.current.length
        : -1;
      if (scanIndex !== scanRef.current) {
        scanRef.current = scanIndex;
        if (scanIndex >= 0 && activeRef.current === null) {
          const sp = orbitPoint(scanIndex, modulesRef.current.length, angle, 1, 1);
          setGaze({ x: Math.max(-1, Math.min(1, sp.x)), y: Math.max(-1, Math.min(1, sp.y)) });
        }
      }
      modulesRef.current.forEach((_, i) => {
        const point = orbitPoint(i, modulesRef.current.length, angle, rx, ry);
        const node = nodeRefs.current[i];
        if (node) {
          const depth = orbitDepth(point, ry);
          const boost = activeRef.current === i ? 1.07 : 1;
          node.style.transform = `translate(-50%, -50%) translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) scale(${(depth.scale * boost).toFixed(3)})`;
          node.style.opacity = activeRef.current === null || activeRef.current === i ? String(depth.opacity) : "";
          node.style.zIndex = String(activeRef.current === i ? 5 : depth.zIndex);
          node.classList.toggle("is-behind", depth.behind);
          node.classList.toggle("is-scanned", i === scanIndex && activeRef.current === null);
          // Tooltip nunca corta: no arco de cima abre para baixo, nas
          // laterais alinha para dentro do painel.
          node.classList.toggle("is-tip-below", point.y < -ry * 0.35);
          node.classList.toggle("is-tip-align-end", point.x > rx * 0.55);
          node.classList.toggle("is-tip-align-start", point.x < -rx * 0.55);
        }
        const lineEl = lineRefs.current[i];
        if (lineEl) { lineEl.setAttribute("x1", String(cx)); lineEl.setAttribute("y1", String(cy)); lineEl.setAttribute("x2", String(cx + point.x)); lineEl.setAttribute("y2", String(cy + point.y)); lineEl.classList.toggle("is-scanned", i === scanIndex && activeRef.current === null); }
        const mod = modulesRef.current[i];
        const recentAt = mod.recentEventAt == null ? null : typeof mod.recentEventAt === "number" ? mod.recentEventAt : Date.parse(mod.recentEventAt);
        const flow = particleFlow({
          badge: mod.badge,
          active: activeRef.current === i,
          reasoning: reasoningRef.current,
          alert: pendingFlowRef.current && !reasoningRef.current,
          recentEventAgeMs: recentAt != null && Number.isFinite(recentAt) ? Date.now() - recentAt : null,
          burstAgeMs: burstRef.current[i] ? now - burstRef.current[i] : null,
          reducedMotion: reduced,
          observation: variant === "torre"
        });
        (["outbound", "inbound"] as ParticleDirection[]).forEach((direction) => {
          const lane = flow[direction];
          for (let k = 0; k < RUBI_PARTICLE_MAX; k++) {
            const el = particleRefs.current[direction][i]?.[k];
            if (!el) continue;
            if (!animatePulses || k >= lane.count) { if (el.style.opacity !== "0") el.style.opacity = "0"; continue; }
            const t = ((now / lane.periodMs) + k / lane.count + i / modulesRef.current.length + (direction === "inbound" ? 0.37 : 0)) % 1;
            const pp = particlePoint(point, t, direction);
            el.style.transform = `translate(${(cx + pp.x).toFixed(1)}px, ${(cy + pp.y).toFixed(1)}px)`;
            el.style.opacity = (Math.sin(t * Math.PI) * lane.opacity).toFixed(3);
            if (el.dataset.r !== String(lane.radius)) { el.dataset.r = String(lane.radius); el.setAttribute("r", String(lane.radius)); }
          }
        });
      });
    };

    applyAngleRef.current = (delta: number) => {
      angle = (angle + delta) % 360;
      angleRef.current = angle;
      position(performance.now(), window.innerWidth > 760);
    };
    const tick = (now: number) => {
      if (!visible || document.hidden || window.innerWidth <= 760) { running = false; return; }
      raf = requestAnimationFrame(tick);
      const interactive = dragRef.current.active || activeRef.current !== null || hoverRef.current;
      if (!interactive && now - lastPaint < 32) return;
      lastPaint = now;
      const dt = Math.min(now - last, 100);
      last = now;
      // Sem interação os núcleos giram visível (~30s/volta); hover no
      // palco desacelera sem congelar; nó ativo/foco pausa (alvo não foge).
      // Velocidade suavizada: entra e sai da pausa sem tranco.
      const drag = dragRef.current;
      if (drag.active) {
        speed = 0; // giro já aplicado no pointermove
      } else if (Math.abs(drag.velocity) > 0.5) {
        // Inércia suave do arrasto, decaindo até o cruzeiro assumir.
        angle = (angle + (drag.velocity * dt) / 1000) % 360;
        angleRef.current = angle;
        drag.velocity *= Math.pow(reduced ? 0.002 : 0.02, dt / 1000);
        speed = 0;
      } else {
        const target = orbitSpeedTarget({ hasActiveNode: activeRef.current !== null, stageHovered: hoverRef.current, reducedMotion: reduced, variant });
        speed += (target - speed) * Math.min(1, dt / 350);
        angle = (angle + (speed * dt) / 1000) % 360;
      }
      speedRef.current = speed;
      angleRef.current = angle;
      position(now, true);
    };
    const start = () => {
      position(performance.now(), window.innerWidth > 760);
      if (running || !visible || document.hidden || window.innerWidth <= 760) return;
      running = true; last = performance.now(); raf = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); }, { threshold: 0.01, rootMargin: "80px" });
    observer.observe(stage);
    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => { stageRect = stage.getBoundingClientRect(); position(performance.now(), window.innerWidth > 760); })
      : null;
    resizeObserver?.observe(stage);
    const onVisibility = () => { if (!document.hidden) start(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", start);
    const onMotionChange = () => { reduced = motionQuery.matches; start(); };
    motionQuery.addEventListener?.("change", onMotionChange);
    start();
    return () => { cancelAnimationFrame(raf); observer.disconnect(); resizeObserver?.disconnect(); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("resize", start); motionQuery.removeEventListener?.("change", onMotionChange); };
  }, [modules.length, honestMotion, variant]);

  function handlePointerMove(event: React.PointerEvent) {
    const el = sectionRef.current;
    if (!el) return;
    const tiltScale = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.3 : 1;
    const rect = el.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    el.style.setProperty("--rubi-tilt-y", `${(x * 9 * tiltScale).toFixed(2)}deg`);
    el.style.setProperty("--rubi-tilt-x", `${(-y * 7 * tiltScale).toFixed(2)}deg`);
    el.style.setProperty("--rubi-shift-x", `${(x * 6 * tiltScale).toFixed(1)}px`);
    el.style.setProperty("--rubi-shift-y", `${(y * 4 * tiltScale).toFixed(1)}px`);
  }
  function resetTilt() {
    const el = sectionRef.current;
    if (!el) return;
    el.style.setProperty("--rubi-tilt-y", "0deg");
    el.style.setProperty("--rubi-tilt-x", "0deg");
    el.style.setProperty("--rubi-shift-x", "0px");
    el.style.setProperty("--rubi-shift-y", "0px");
  }

  // Puxar o aro: nasce em qualquer ponto do palco — inclusive sobre a
  // Rubi e os núcleos (antes o closest("button") matava o gesto justo
  // nos pontos óbvios de pegar). Clique continua valendo: só suprime
  // o clique quando houve arrasto de verdade (> limiar).
  function onStagePointerDown(event: React.PointerEvent) {
    unlockRubiSound();
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("input, select, textarea, a, [data-no-drag]")) return;
    const drag = dragRef.current;
    drag.active = true;
    drag.moved = false;
    drag.velocity = 0;
    drag.startX = event.clientX;
    drag.startY = event.clientY;
    drag.lastX = event.clientX;
    drag.lastTime = performance.now();
    stageRef.current?.setPointerCapture?.(event.pointerId);
    stageRef.current?.classList.add("is-dragging");
  }
  function onStagePointerMove(event: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag.active) return;
    if (event.buttons === 0) { onStagePointerUp(event); return; }
    const totalX = event.clientX - drag.startX;
    const totalY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(totalX, totalY) < 5) return;
    drag.moved = true;
    if (window.innerWidth <= 760) return; // celular: swipe horizontal no fim
    // Puxar para o lado gira: delta pelo deslocamento horizontal, não
    // pelo ângulo ao centro (puxar na lateral do aro quase não mudava
    // o ângulo e o aro parecia travado).
    const now = performance.now();
    const delta = (event.clientX - drag.lastX) * 0.35;
    drag.lastX = event.clientX;
    const dt = Math.max(now - drag.lastTime, 1);
    drag.velocity = (delta / dt) * 1000;
    drag.lastTime = now;
    if (delta !== 0) applyAngleRef.current?.(delta);
  }
  function onStagePointerUp(event: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    stageRef.current?.classList.remove("is-dragging");
    if (drag.moved) drag.suppressClick = true;
    if (window.innerWidth <= 760) {
      // Grade do celular: só swipe horizontal intencional gira a seleção;
      // rolagem vertical da página nunca vira gesto do aro.
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && modules.length) {
        const current = activeRef.current ?? 0;
        const next = (current + (dx < 0 ? 1 : -1) + modules.length) % modules.length;
        focusNode(next);
        nodeRefs.current[next]?.focus();
      }
      drag.velocity = 0;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) drag.velocity *= 0.3;
  }
  function onStageClickCapture(event: React.MouseEvent) {
    const drag = dragRef.current;
    if (!drag.suppressClick) return;
    drag.suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  const activeModule = activeNode === null ? null : modules[activeNode];
  const [rubiColor, setRubiColor] = useState("#c2694a");
  const [rubiOriginal, setRubiOriginal] = useState(true);
  useEffect(() => { setRubiColor(syncRubiColor(workspaceKey)); setRubiOriginal(!hasRubiColorChoice(workspaceKey)); }, [workspaceKey]);
  const [commandQuery, setCommandQuery] = useState("");
  const [commandFocused, setCommandFocused] = useState(false);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const suggestions = modules.filter((mod) =>
    !commandQuery || normalize(`${mod.label} ${mod.hint ?? ""}`).includes(normalize(commandQuery))
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault(); commandInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label={ariaLabel}
      className={`rubi-command-center is-${variant}${activeNode !== null ? " has-active-node" : ""}${isReasoning ? " is-reasoning" : ""}`}
      data-rubi-state={effectiveState}
      style={activeModule ? ({ "--active-node-color": moduleColor(activeModule) } as React.CSSProperties) : undefined}
      onPointerMove={handlePointerMove}
      onPointerDown={unlockRubiSound}
      onKeyDown={unlockRubiSound}
      onPointerEnter={() => { hoverRef.current = true; }}
      onPointerLeave={() => { hoverRef.current = false; resetTilt(); }}
    >
      <div className="rubi-ambient" aria-hidden="true" />
      {organizationId && <RubiTransparencyHud organizationId={organizationId} />}
      <div className="rubi-color-control">
        <button type="button" className="rubi-color-toggle" title={soundOn ? "Desligar sons da Central" : "Ligar sons da Central"}
          aria-label={soundOn ? "Desligar sons da Central" : "Ligar sons da Central"} aria-pressed={soundOn}
          onClick={() => { unlockRubiSound(); setSoundOn(writeRubiSound(!soundOn)); }}>
          <span aria-hidden="true" style={{ fontSize: 15, lineHeight: 1, opacity: soundOn ? 1 : 0.45 }}>{soundOn ? "♪" : "♪̸"}</span>
        </button>
        <button type="button" className="rubi-color-toggle" title="Cor da Rubi" aria-label="Cor da Rubi"
          aria-expanded={colorPanelOpen} onClick={() => setColorPanelOpen((open) => !open)}>
          <span className="rubi-color-toggle-dot" aria-hidden="true" />
        </button>
        {colorPanelOpen && (
          <div className="rubi-color-panel" role="group" aria-label="Cor da Rubi">
            <span className="rubi-color-panel-title">Cor da Rubi</span>
            <div className="rubi-color-picker">
              <button type="button" aria-label="Cor original da Rubi" title="Original" aria-pressed={rubiOriginal}
                className={`rubi-color-original${rubiOriginal ? " is-selected" : ""}`}
                onClick={() => { setRubiColor(resetRubiColor(workspaceKey)); setRubiOriginal(true); }}>
                <span className="rubi-color-original-dot" style={{ background: RUBI_DEFAULT_COLOR }} aria-hidden="true" />
                Original
              </button>
              {RUBI_COLOR_PRESETS.map((preset) => (
                <button key={preset} type="button" aria-label={`Cor ${preset}`} title="Cor da Rubi"
                  className={!rubiOriginal && rubiColor === preset ? "is-selected" : ""} aria-pressed={!rubiOriginal && rubiColor === preset}
                  style={{ background: preset }}
                  onClick={() => { setRubiColor(applyRubiColor(workspaceKey, preset)); setRubiOriginal(false); }} />
              ))}
            </div>
            <label className="rubi-color-free">
              <input type="color" value={rubiColor} aria-label="Escolher qualquer cor para a Rubi"
                onChange={(event) => { setRubiColor(applyRubiColor(workspaceKey, event.target.value)); setRubiOriginal(false); }} />
              Qualquer cor
            </label>
          </div>
        )}
      </div>
      <form
        className="rubi-command-bar"
        role="search"
        onSubmit={(event) => { event.preventDefault(); suggestions[0]?.onClick(); }}
      >
        <input
          ref={commandInputRef}
          className="rubi-command-input"
          type="search"
          value={commandQuery}
          onChange={(event) => setCommandQuery(event.target.value)}
          onFocus={() => setCommandFocused(true)}
          onBlur={() => setCommandFocused(false)}
          placeholder="Buscar comando…  ( / )"
          aria-label="Buscar comando da Rubi"
        />
        {(commandFocused || commandQuery) && suggestions.length > 0 && (
          <div className="rubi-command-suggestions" aria-label="Comandos sugeridos">
            {suggestions.slice(0, 6).map((mod) => (
              <button
                key={mod.label}
                type="button"
                style={{ "--node-color": moduleColor(mod) } as React.CSSProperties}
                onMouseDown={(event) => event.preventDefault()}
                onClick={mod.onClick}
              >
                {mod.label}{mod.status ? ` · ${mod.status}` : ""}
              </button>
            ))}
          </div>
        )}
      </form>
      <div ref={stageRef} className="rubi-orbit-stage" role="group" aria-label="Aro de núcleos: arraste para girar"
        onPointerDown={onStagePointerDown} onPointerMove={onStagePointerMove}
        onPointerUp={onStagePointerUp} onPointerCancel={onStagePointerUp}
        onClickCapture={onStageClickCapture}>
        <div className="rubi-hud-rings" aria-hidden="true">
          <span className="rubi-hud-ring is-orbit" />
          <span className="rubi-hud-ring is-inner" />
          {variant === "torre" && <span className="rubi-torre-scan" />}
        </div>
        <svg className="rubi-neural" aria-hidden="true">
          {modules.map((mod, i) => {
            const p = orbitPoint(i, modules.length, 24, RUBI_STAGE_PROFILES[variant].radiusX, RUBI_STAGE_PROFILES[variant].radiusY);
            return (
              <g key={mod.label}>
                <line
                  ref={(el) => { lineRefs.current[i] = el; }}
                  style={{ "--node-color": moduleColor(mod) } as React.CSSProperties}
                  className={`rubi-neural-line${activeNode === i ? " is-active" : ""}`}
                  x1="50%" y1="50%"
                  x2="50%" y2="50%"
                />
                {(["outbound", "inbound"] as ParticleDirection[]).map((direction) =>
                  Array.from({ length: RUBI_PARTICLE_MAX }, (_, k) => (
                    <circle
                      key={`${direction}-${k}`}
                      ref={(el) => {
                        particleRefs.current[direction][i] ??= [];
                        particleRefs.current[direction][i][k] = el;
                      }}
                      className={`rubi-neural-pulse rubi-particle is-${direction}`}
                      r="2"
                      fill={moduleColor(mod)}
                      cx="0" cy="0" opacity="0"
                    />
                  ))
                )}
              </g>
            );
          })}
        </svg>
        <div className="rubi-center">
          {variant === "torre" ? (
            /* Torre sem corpo da Rubi: centro é núcleo cerebral/instrumento
               escaneando as áreas; presença dela só por partículas,
               registros e transparência. */
            <div className="torre-brain-nucleus" role="img" aria-label="Núcleo da Torre de Controle escaneando as áreas da operação">
              <span className="torre-brain-ring is-outer" aria-hidden="true" />
              <span className="torre-brain-ring is-mid" aria-hidden="true" />
              <span className="torre-brain-ring is-inner" aria-hidden="true" />
              <span className="torre-brain-core" aria-hidden="true">
                <RsbuildIcon name="control-tower" size={44} strokeWidth={1.6} />
              </span>
              {Array.from({ length: 8 }, (_, k) => (
                <span key={k} className="torre-synapse" aria-hidden="true" style={{ "--synapse-angle": `${k * 45}deg`, animationDelay: `${(k * 0.35).toFixed(2)}s` } as React.CSSProperties} />
              ))}
            </div>
          ) : onCenterClick ? (
            <button type="button" className="rubi-stage" onClick={() => { setAckUntil(Date.now() + 1100); onCenterClick(); }} aria-label={centerLabel} title={centerLabel} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", minHeight: 44 }}>
              <RubiPresence state={effectiveState} size={232} gaze={gaze} />
            </button>
          ) : (
            <button type="button" className="rubi-stage" aria-label="Rubi" title="Rubi" onClick={() => setAckUntil(Date.now() + 1100)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", minHeight: 44 }}>
              <RubiPresence state={effectiveState} size={232} gaze={gaze} />
            </button>
          )}
        </div>
        {modules.map((mod, i) => {
          const p = orbitPoint(i, modules.length, 24, RUBI_STAGE_PROFILES[variant].radiusX, RUBI_STAGE_PROFILES[variant].radiusY);
          const depth = orbitDepth(p, RUBI_STAGE_PROFILES[variant].radiusY);
          return (
            <button
              key={mod.label}
              ref={(el) => { nodeRefs.current[i] = el; }}
              type="button"
              className={`rubi-node-btn rubi-orbit-node${activeNode === i ? " is-active" : ""}`}
              onClick={mod.onClick}
              onPointerEnter={() => focusNode(i)}
              onPointerLeave={() => focusNode(null)}
              onFocus={() => focusNode(i)}
              onBlur={() => focusNode(null)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const next = (i + (event.key === "ArrowRight" ? 1 : -1) + modules.length) % modules.length;
                nodeRefs.current[next]?.focus();
              }}
              aria-label={mod.hint ? `${mod.label} — ${mod.hint}` : mod.label}
              style={{
                "--node-color": moduleColor(mod),
                transform: `translate(-50%, -50%) translate(${p.x}px, ${p.y}px) scale(${depth.scale})`,
                opacity: depth.opacity,
                zIndex: depth.zIndex
              } as React.CSSProperties}
            >
              <span className="rubi-node-core" aria-hidden="true" style={{ animationDelay: `${(i * 0.45).toFixed(2)}s` }}>
                <span className="rubi-node-brackets"><i /><i /><i /><i /></span>
                <RsbuildIcon name={mod.icon ?? "matching"} size={28} strokeWidth={2} />
                {typeof mod.badge === "number" && mod.badge > 0 && <span className="rubi-node-badge">{mod.badge}</span>}
              </span>
              <span className="rubi-node-label">{mod.label}</span>
              {mod.status && <span className="rubi-node-status">{mod.status}</span>}
              {mod.hint && <span className="rubi-node-tip" role="tooltip">{mod.hint}</span>}
            </button>
          );
        })}
      </div>
      {reasoningChainLoading && !reasoningChain && (
        <div className="rubi-reasoning-chain is-skeleton" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="rubi-chain-step"><span className="rubi-chain-skeleton-dot" /><span className="rubi-chain-skeleton-bar" /></span>
          ))}
        </div>
      )}
      {reasoningChain && (
        <ol className={`rubi-reasoning-chain${reasoningChain.live ? " is-live" : ""}`} aria-label={`Como a Rubi pensa: ${reasoningChain.summary}`}>
          {reasoningChain.steps.map((step, i) => (
            <li key={step.id} className={`rubi-chain-step is-${step.state}`} aria-current={step.state === "current" ? "step" : undefined}>
              <span className="rubi-chain-dot" aria-hidden="true" />
              <span className="rubi-chain-label">{step.label}</span>
              <span className="rubi-chain-detail">{step.detail}</span>
              {i < reasoningChain.steps.length - 1 && <span className="rubi-chain-link" aria-hidden="true"><span className="rubi-chain-packet" /></span>}
            </li>
          ))}
        </ol>
      )}
      <div className="rubi-center-copy">
        <div className="eyebrow">{eyebrow}</div>
        <span className="rubi-state-chip" role="status" aria-label={`Estado da Rubi: ${effectiveState}`}>{effectiveState}</span>
        <p style={{ margin: 0, color: "#ece1cf", fontSize: 15, lineHeight: 1.55 }}>{activeModule?.hint ?? line}</p>
        <span style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          <button type="button" className="primary-button" disabled={primaryDisabled} onClick={onPrimary} style={{ minHeight: 44 }}>
            {primaryLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              style={{ minHeight: 44, padding: "10px 18px", borderRadius: 999, border: "1px solid rgba(236,225,207,.35)", background: "transparent", color: "#ece1cf", fontWeight: 650, cursor: "pointer" }}
            >
              {secondaryLabel}
            </button>
          )}
        </span>
        {result}
      </div>
    </section>
  );
}
