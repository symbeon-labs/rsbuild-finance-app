"use client";

import { useEffect, useRef, useState } from "react";
import { RubiSprite } from "@/app/components/ai/pet-sprite";
import type { AssistantState } from "@/lib/assistant-motion";

export type RubiPresenceState = "observando" | "pensando" | "propondo" | "aguardando" | "concluido";

const STATE_LABEL: Record<RubiPresenceState, string> = {
  observando: "Observando a operação",
  pensando: "Pensando",
  propondo: "Propondo próximo passo",
  aguardando: "Aguardando sua aprovação",
  concluido: "Concluído"
};

/**
 * Identidade única: a Rubi da Central é a mesma do botão flutuante —
 * mesmo núcleo negro, mesma silhueta, mesmos padrões de olhos e de
 * animação (RubiSprite). Aqui ela só está maior, no centro de anéis
 * orbitais HUD finos e sóbrios. Nada de personagem redesenhada,
 * nada de pentágono/teia, nada de brilho infantil.
 */
const SPRITE_STATE: Record<RubiPresenceState, AssistantState> = {
  observando: "idle",
  pensando: "thinking",
  propondo: "confident",
  aguardando: "attention",
  concluido: "happy"
};

export function RubiPresence({ state = "observando", size = 128 }: { state?: RubiPresenceState; size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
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

  const spriteSize = Math.round(size * 0.58);
  return (
    <div
      ref={ref}
      className={`rubi-presence is-${state}${paused ? " is-paused" : ""}`}
      role="img"
      aria-label={`Rubi — ${STATE_LABEL[state]}`}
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
      <span className="rubi-presence-core">
        <RubiSprite state={SPRITE_STATE[state]} size={spriteSize} />
      </span>
    </div>
  );
}
