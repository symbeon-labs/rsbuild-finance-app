"use client";

import { useRef } from "react";

import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";

export type RubiOrbitModule = {
  label: string;
  hint?: string;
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
  const renderModule = (mod: RubiOrbitModule, index: number) => (
    <button key={mod.label} type="button" className="rubi-orbit-module" onClick={mod.onClick} style={{ "--gem": GEM_COLORS[index % GEM_COLORS.length] } as React.CSSProperties}>
      <span className="rubi-orbit-dot" aria-hidden="true" />
      <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
        <strong style={{ fontSize: 14, lineHeight: 1.3 }}>{mod.label}</strong>
        {mod.hint && <span style={{ color: "rgba(247,234,217,.88)", fontSize: 12.5, lineHeight: 1.45 }}>{mod.hint}</span>}
      </span>
      {typeof mod.badge === "number" && mod.badge > 0 && (
        <span aria-label={`${mod.badge} pendente(s)`} style={{ marginLeft: "auto", minWidth: 24, height: 24, padding: "0 7px", borderRadius: 999, background: "#e11d48", color: "#fff", fontSize: 12.5, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{mod.badge}</span>
      )}
    </button>
  );

  return (
    <section ref={sectionRef} aria-label="Central de comandos da Rubi" className="rubi-command-center" onPointerMove={handlePointerMove} onPointerLeave={resetTilt}>
      <div className="rubi-orbit">
        <div className="rubi-orbit-col left">{left.map((mod, i) => renderModule(mod, i))}</div>
        <div className="rubi-center">
          {onCenterClick ? (
            <button type="button" className="rubi-stage" onClick={onCenterClick} aria-label={centerLabel} title={centerLabel} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", minHeight: 44 }}>
              <RubiPresence state={state} size={196} />
              <div className="rubi-platform" aria-hidden="true" />
            </button>
          ) : (
            <div className="rubi-stage">
              <RubiPresence state={state} size={196} />
              <div className="rubi-platform" aria-hidden="true" />
            </div>
          )}
          <div className="eyebrow">{eyebrow}</div>
          <p style={{ margin: 0, color: "#f7ead9", fontSize: 15, lineHeight: 1.55 }}>{line}</p>
          <button type="button" className="primary-button" onClick={onPrimary} style={{ minHeight: 44 }}>
            {primaryLabel}
          </button>
        </div>
        <div className="rubi-orbit-col right">{right.map((mod, i) => renderModule(mod, half + i))}</div>
      </div>
    </section>
  );
}
