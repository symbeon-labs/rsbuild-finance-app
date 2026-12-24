"use client";

import { useEffect, useState } from "react";
import { RubiSprite } from "@/app/components/ai/pet-sprite";
import { useRubiGaze } from "@/app/components/ai/use-rubi-gaze";
import { RUBI_EXPRESSION_LABELS, RUBI_EXPRESSION_SPRITE_STATE, type RubiExpression } from "@/lib/assistant-motion";

/** As sete expressões canônicas, sempre de estado real. */
export type RubiPresenceState = RubiExpression;

/**
 * Identidade única: a Rubi da Central é a mesma do botão flutuante —
 * mesmo núcleo negro, mesma silhueta, mesmos padrões de olhos e de
 * animação (RubiSprite). Aqui ela só está maior, no centro de anéis
 * orbitais HUD finos e sóbrios. Nada de personagem redesenhada,
 * nada de pentágono/teia, nada de brilho infantil.
 */
export function RubiPresence({ state = "observando", size = 128, gaze }: {
  state?: RubiPresenceState;
  size?: number;
  /** Olhar acompanha o núcleo focado (direção normalizada -1..1). */
  gaze?: { x: number; y: number } | null;
}) {
  const ref = useRubiGaze<HTMLDivElement>();
  const [paused, setPaused] = useState(false);

  // Performance: fora da tela ou aba oculta, a animação pausa.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let visible = true;
    const sync = () => setPaused(!visible || document.hidden);
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        sync();
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const spriteSize = Math.round(size * 0.86);
  return (
    <div
      ref={ref}
      className={`rubi-presence is-${state}${paused ? " is-paused" : ""}`}
      role="img"
      aria-label={`Rubi — ${RUBI_EXPRESSION_LABELS[state]}`}
      style={{ width: size, height: size }}
    >
      {/* Anéis orbitais HUD: linhas finas, marcas técnicas discretas e um
          único arco de acento terracota girando muito devagar. Sem glow,
          sem raios para vértices, sem peça colorida atrás dela. */}
      <svg className="rubi-hud" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <circle cx="60" cy="60" r="57" fill="none" stroke="rgba(236,225,207,.16)" strokeWidth="1" />
        <circle
          className="rubi-hud-arc"
          cx="60" cy="60" r="57" fill="none"
          stroke="rgba(194,105,74,.65)" strokeWidth="1.4" strokeLinecap="round"
          strokeDasharray="36 322"
        />
        <circle
          className="rubi-hud-ticks"
          cx="60" cy="60" r="51" fill="none"
          stroke="rgba(236,225,207,.30)" strokeWidth="3"
          strokeDasharray="1 5.41"
        />
        <circle cx="60" cy="60" r="45" fill="none" stroke="rgba(236,225,207,.12)" strokeWidth="1" />
        {/* marcas cardinais curtas, linguagem de instrumento */}
        <g stroke="rgba(236,225,207,.38)" strokeWidth="1">
          <path d="M60 0v5M60 115v5M0 60h5M115 60h5" />
        </g>
        {/* núcleo negro: o mesmo disco do botão, só maior — a Rubi de
            hoje, sem redesenho. A dimensão vem do aro/plano inclinado,
            da sombra no chão orbital e da profundidade dos núcleos. */}
        <circle cx="60" cy="60" r="41" fill="#101012" stroke="rgba(236,225,207,.18)" strokeWidth="1" />
      </svg>
      <span className="rubi-floor-shadow" aria-hidden="true" />
      <span
        className="rubi-presence-core"
        style={gaze ? ({ "--rubi-gaze-x": `${(gaze.x * 11).toFixed(1)}px`, "--rubi-gaze-y": `${(gaze.y * 7).toFixed(1)}px`, "--rubi-gaze-tilt": `${(gaze.x * 4).toFixed(1)}deg` } as React.CSSProperties) : undefined}
      >
        <RubiSprite state={RUBI_EXPRESSION_SPRITE_STATE[state]} expression={state} size={spriteSize} />
      </span>
    </div>
  );
}
