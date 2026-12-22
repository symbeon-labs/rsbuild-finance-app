"use client";

import { useRef, useState } from "react";

import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";

export type RubiOrbitModule = {
  label: string;
  hint?: string;
  icon?: RsbuildIconName;
  badge?: number;
  onClick: () => void;
};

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

/**
 * Central de comandos: Rubi no centro, módulos ao redor em órbita leve
 * ligados por conexões sutis. Sem 3D pesado; no celular a Rubi fica no
 * topo e os módulos viram grade organizada abaixo.
 */
export function RubiCommandCenter({ eyebrow, line, state = "observando", primaryLabel, onPrimary, onCenterClick, centerLabel = "Abrir painel da Rubi", modules }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const [activeNode, setActiveNode] = useState<number | null>(null);
  const half = Math.ceil(modules.length / 2);
  // Tilt leve seguindo mouse/toque: rotateX/rotateY limitados via CSS vars,
  // sem re-render; retorno suave ao sair. Reduced-motion desliga no CSS.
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
  const left = modules.slice(0, half);
  const right = modules.slice(half);

  const GEM_COLORS = ["#38bdf8", "#e11d48", "#f5a524", "#a78bfa", "#34d399", "#fb7185"];
  const activeModule = activeNode === null ? null : modules[activeNode];
  // Nós de jogo: ícone grande + rótulo curto; descrição só no tooltip
  // (hover/foco) e na linha da Rubi, que reage ao nó ativo.
  const renderModule = (mod: RubiOrbitModule, index: number) => (
    <button
      key={mod.label}
      type="button"
      className={`rubi-node-btn${activeNode === index ? " is-active" : ""}`}
      onClick={mod.onClick}
      onPointerEnter={() => setActiveNode(index)}
      onPointerLeave={() => setActiveNode(null)}
      onFocus={() => setActiveNode(index)}
      onBlur={() => setActiveNode(null)}
      aria-label={mod.hint ? `${mod.label} — ${mod.hint}` : mod.label}
      style={{ "--gem": GEM_COLORS[index % GEM_COLORS.length] } as React.CSSProperties}
    >
      <span className="rubi-node-link" aria-hidden="true" />
      <span className="rubi-node-core" aria-hidden="true">
        <RsbuildIcon name={mod.icon ?? "matching"} size={30} />
        {typeof mod.badge === "number" && mod.badge > 0 && <span className="rubi-node-badge">{mod.badge}</span>}
      </span>
      <span className="rubi-node-label">{mod.label}</span>
      {mod.hint && <span className="rubi-node-tip" role="tooltip">{mod.hint}</span>}
    </button>
  );

  return (
    <section ref={sectionRef} aria-label="Central de comandos da Rubi" className="rubi-command-center" onPointerMove={handlePointerMove} onPointerLeave={resetTilt}>
      <div className="rubi-orbit">
        <div className="rubi-orbit-col left">{left.map((mod, i) => renderModule(mod, i))}</div>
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
          <div className="eyebrow">{eyebrow}</div>
          <p style={{ margin: 0, color: "#f7ead9", fontSize: 15, lineHeight: 1.55 }}>{activeModule?.hint ?? line}</p>
          <button type="button" className="primary-button" onClick={onPrimary} style={{ minHeight: 44 }}>
            {primaryLabel}
          </button>
        </div>
        <div className="rubi-orbit-col right">{right.map((mod, i) => renderModule(mod, half + i))}</div>
      </div>
    </section>
  );
}
