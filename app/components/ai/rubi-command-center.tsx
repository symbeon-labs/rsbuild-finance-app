"use client";

import { useEffect, useRef, useState } from "react";

import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";
import { orbitPoint, pulsePoint } from "@/lib/rubi-orbit";

export type RubiOrbitModule = {
  label: string;
  hint?: string;
  icon?: RsbuildIconName;
  badge?: number;
  /** Cor de identidade do núcleo (sóbria); padrão vem do mapa por módulo. */
  color?: string;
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
  Feedback: "#b3a67f"
};

function moduleColor(mod: RubiOrbitModule) {
  return mod.color ?? MODULE_COLORS[mod.label] ?? "#d98a68";
}

type Props = {
  eyebrow: string;
  line: string;
  state?: RubiPresenceState;
  primaryLabel: string;
  onPrimary: () => void;
  onCenterClick?: () => void;
  centerLabel?: string;
  modules: RubiOrbitModule[];
};

const RADIUS_X = 292;
const RADIUS_Y = 196;

/**
 * Central de comandos: Rubi no núcleo negro central, módulos orbitando
 * ao redor dela sobre anéis HUD finos, cada núcleo com cor própria sóbria
 * e conexão neural limpa na cor do módulo. Sem interação os núcleos
 * giram; hover na Central desacelera e hover/foco num núcleo acende
 * núcleo + conexão + pulso na cor dele, com os demais recuando.
 * Paleta de instrumento profissional — sem pentágono/teia, sem brilho infantil.
 * Foco/nó ativo pausa (alvo não foge do teclado),
 * celular vira grade estática e reduced-motion fica parado.
 * Posições via refs + transform, sem re-render por frame.
 */
export function RubiCommandCenter({ eyebrow, line, state = "observando", primaryLabel, onPrimary, onCenterClick, centerLabel = "Abrir painel da Rubi", modules }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lineRefs = useRef<Array<SVGLineElement | null>>([]);
  const pulseRefs = useRef<Array<SVGCircleElement | null>>([]);
  const [activeNode, setActiveNode] = useState<number | null>(null);
  const activeRef = useRef<number | null>(null);
  const hoverRef = useRef(false);
  activeRef.current = activeNode;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let angle = 0;
    let speed = 0;
    let last = performance.now();
    let visible = true;
    let running = false;
    const tick = (now: number) => {
      if (!visible || document.hidden || window.innerWidth <= 760) { running = false; return; }
      raf = requestAnimationFrame(tick);
      const dt = Math.min(now - last, 100);
      last = now;
      // Sem interação os núcleos giram (volta em ~60s); hover na Central
      // desacelera para mirar; nó ativo/foco pausa (alvo não foge).
      // Velocidade suavizada: entra e sai da pausa sem tranco.
      const target = activeRef.current !== null ? 0 : hoverRef.current ? 1.2 : 6; // graus/s
      speed += (target - speed) * Math.min(1, dt / 450);
      angle = (angle + (speed * dt) / 1000) % 360;
      const rect = stage.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height * 0.46;
      const rx = Math.min(RADIUS_X, rect.width / 2 - 64);
      modules.forEach((_, i) => {
        const p = orbitPoint(i, modules.length, angle, rx, RADIUS_Y);
        const node = nodeRefs.current[i];
        if (node) node.style.transform = `translate(-50%, -50%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        const lineEl = lineRefs.current[i];
        if (lineEl) { lineEl.setAttribute("x1", String(cx)); lineEl.setAttribute("y1", String(cy)); lineEl.setAttribute("x2", String(cx + p.x)); lineEl.setAttribute("y2", String(cy + p.y)); }
        const pulse = pulseRefs.current[i];
        if (pulse) {
          const t = ((now / 3600) + i / modules.length) % 1;
          const pp = pulsePoint(p, t);
          pulse.setAttribute("cx", String(cx + pp.x));
          pulse.setAttribute("cy", String(cy + pp.y));
          const isActive = activeRef.current === i;
          pulse.setAttribute("opacity", String(Math.sin(t * Math.PI) * (isActive ? 0.95 : 0.4)));
          pulse.setAttribute("r", isActive ? "3.4" : "2.2");
        }
      });
    };
    const start = () => { if (!running && visible && !document.hidden) { running = true; last = performance.now(); raf = requestAnimationFrame(tick); } };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); }, { threshold: 0.05 });
    observer.observe(stage);
    const onVisibility = () => { if (!document.hidden) start(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", start);
    start();
    return () => { cancelAnimationFrame(raf); observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("resize", start); };
  }, [modules]);

  function handlePointerMove(event: React.PointerEvent) {
    const el = sectionRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    el.style.setProperty("--rubi-tilt-y", `${(x * 9).toFixed(2)}deg`);
    el.style.setProperty("--rubi-tilt-x", `${(-y * 7).toFixed(2)}deg`);
    el.style.setProperty("--rubi-shift-x", `${(x * 6).toFixed(1)}px`);
    el.style.setProperty("--rubi-shift-y", `${(y * 4).toFixed(1)}px`);
  }
  function resetTilt() {
    const el = sectionRef.current;
    if (!el) return;
    el.style.setProperty("--rubi-tilt-y", "0deg");
    el.style.setProperty("--rubi-tilt-x", "0deg");
    el.style.setProperty("--rubi-shift-x", "0px");
    el.style.setProperty("--rubi-shift-y", "0px");
  }

  const activeModule = activeNode === null ? null : modules[activeNode];

  return (
    <section
      ref={sectionRef}
      aria-label="Central de comandos da Rubi"
      className={`rubi-command-center${activeNode !== null ? " has-active-node" : ""}`}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => { hoverRef.current = true; }}
      onPointerLeave={() => { hoverRef.current = false; resetTilt(); }}
    >
      <div ref={stageRef} className="rubi-orbit-stage">
        <div className="rubi-hud-rings" aria-hidden="true">
          <span className="rubi-hud-ring is-orbit" />
          <span className="rubi-hud-ring is-inner" />
        </div>
        <svg className="rubi-neural" aria-hidden="true">
          {modules.map((mod, i) => {
            const p = orbitPoint(i, modules.length, 0, RADIUS_X, RADIUS_Y);
            return (
              <g key={mod.label}>
                <line
                  ref={(el) => { lineRefs.current[i] = el; }}
                  style={{ "--node-color": moduleColor(mod) } as React.CSSProperties}
                  className={`rubi-neural-line${activeNode === i ? " is-active" : ""}`}
                  x1="50%" y1="46%"
                  x2="50%" y2="46%"
                />
                <circle
                  ref={(el) => { pulseRefs.current[i] = el; }}
                  className="rubi-neural-pulse"
                  r="2.2"
                  fill={moduleColor(mod)}
                  cx="50%" cy="46%" opacity="0"
                />
              </g>
            );
          })}
        </svg>
        <div className="rubi-center">
          {onCenterClick ? (
            <button type="button" className="rubi-stage" onClick={onCenterClick} aria-label={centerLabel} title={centerLabel} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", minHeight: 44 }}>
              <RubiPresence state={activeModule ? "pensando" : state} size={196} />
              <div className="rubi-platform" aria-hidden="true" />
            </button>
          ) : (
            <div className="rubi-stage">
              <RubiPresence state={activeModule ? "pensando" : state} size={196} />
              <div className="rubi-platform" aria-hidden="true" />
            </div>
          )}
        </div>
        {modules.map((mod, i) => {
          const p = orbitPoint(i, modules.length, 0, RADIUS_X, RADIUS_Y);
          return (
            <button
              key={mod.label}
              ref={(el) => { nodeRefs.current[i] = el; }}
              type="button"
              className={`rubi-node-btn rubi-orbit-node${activeNode === i ? " is-active" : ""}`}
              onClick={mod.onClick}
              onPointerEnter={() => setActiveNode(i)}
              onPointerLeave={() => setActiveNode(null)}
              onFocus={() => setActiveNode(i)}
              onBlur={() => setActiveNode(null)}
              aria-label={mod.hint ? `${mod.label} — ${mod.hint}` : mod.label}
              style={{
                "--node-color": moduleColor(mod),
                transform: `translate(-50%, -50%) translate(${p.x}px, ${p.y}px)`
              } as React.CSSProperties}
            >
              <span className="rubi-node-core" aria-hidden="true">
                <RsbuildIcon name={mod.icon ?? "matching"} size={26} />
                {typeof mod.badge === "number" && mod.badge > 0 && <span className="rubi-node-badge">{mod.badge}</span>}
              </span>
              <span className="rubi-node-label">{mod.label}</span>
              {mod.hint && <span className="rubi-node-tip" role="tooltip">{mod.hint}</span>}
            </button>
          );
        })}
      </div>
      <div className="rubi-center-copy">
        <div className="eyebrow">{eyebrow}</div>
        <p style={{ margin: 0, color: "#ece1cf", fontSize: 15, lineHeight: 1.55 }}>{activeModule?.hint ?? line}</p>
        <button type="button" className="primary-button" onClick={onPrimary} style={{ minHeight: 44 }}>
          {primaryLabel}
        </button>
      </div>
    </section>
  );
}
