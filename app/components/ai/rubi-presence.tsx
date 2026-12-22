"use client";

import { useEffect, useId, useRef, useState } from "react";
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
 * mesmo núcleo circular, mesma silhueta, mesmos padrões de olhos e de
 * animação (RubiSprite). Aqui ela só está maior, no centro de um pentágono
 * tecnológico com circuitos para os módulos. Nada de personagem redesenhada.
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
  const uid = useId().replace(/:/g, "");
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

  const spriteSize = Math.round(size * 0.62);
  return (
    <div
      ref={ref}
      className={`rubi-presence${paused ? " is-paused" : ""}`}
      role="img"
      aria-label={`Rubi — ${STATE_LABEL[state]}`}
      style={{ width: size, height: size }}
    >
      {/* Pentágono tecnológico: ela no centro, circuitos saindo dos
          vértices para os módulos. Sem peça vermelha atrás — só linhas
          luminosas discretas e pulsos leves (opacity/transform). */}
      <svg className="rubi-pentagon" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`${uid}-rubi-pent-glow`} cx="50%" cy="48%" r="55%">
            <stop offset="0%" stopColor="#fb7185" stopOpacity=".16" />
            <stop offset="60%" stopColor="#e11d48" stopOpacity=".06" />
            <stop offset="100%" stopColor="#e11d48" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="58" r="56" fill={`url(#${uid}-rubi-pent-glow)`} />
        {/* circuitos dos vértices para fora, com dobra e nó terminal */}
        <g fill="none" stroke="rgba(251,113,133,.55)" strokeWidth="1">
          <path className="rubi-circuit" d="M60 10 V2" />
          <path className="rubi-circuit" d="M105.6 43.2 H114 L118 39" />
          <path className="rubi-circuit" d="M88.2 96.8 L96 104.6 H104" />
          <path className="rubi-circuit" d="M31.8 96.8 L24 104.6 H16" />
          <path className="rubi-circuit" d="M14.4 43.2 H6 L2 39" />
        </g>
        <g fill="#f5a524">
          <circle className="rubi-node" cx="60" cy="2" r="1.8" />
          <circle className="rubi-node" cx="118" cy="39" r="1.8" />
          <circle className="rubi-node" cx="104" cy="104.6" r="1.8" />
          <circle className="rubi-node" cx="16" cy="104.6" r="1.8" />
          <circle className="rubi-node" cx="2" cy="39" r="1.8" />
        </g>
        {/* pentágono externo e interno */}
        <polygon points="60,10 105.6,43.2 88.2,96.8 31.8,96.8 14.4,43.2" fill="rgba(225,29,72,.05)" stroke="rgba(251,113,133,.75)" strokeWidth="1.3" strokeLinejoin="round" />
        <polygon points="60,24 92.3,47.5 80,85.5 40,85.5 27.7,47.5" fill="none" stroke="rgba(245,165,36,.4)" strokeWidth="1" strokeLinejoin="round" />
        {/* raios centro -> vértices */}
        <g stroke="rgba(247,234,217,.18)" strokeWidth=".8">
          <path d="M60 58 L60 10M60 58 L105.6 43.2M60 58 L88.2 96.8M60 58 L31.8 96.8M60 58 L14.4 43.2" />
        </g>
        <g fill="#fb7185">
          <circle cx="60" cy="10" r="2.4" /><circle cx="105.6" cy="43.2" r="2.4" />
          <circle cx="88.2" cy="96.8" r="2.4" /><circle cx="31.8" cy="96.8" r="2.4" />
          <circle cx="14.4" cy="43.2" r="2.4" />
        </g>
        {/* plataforma */}
        <ellipse cx="60" cy="110" rx="30" ry="5" fill="none" stroke="rgba(245,165,36,.45)" strokeWidth="1" />
        <ellipse cx="60" cy="110" rx="19" ry="3.2" fill="none" stroke="rgba(251,113,133,.4)" strokeWidth=".8" />
      </svg>
      <span className="rubi-presence-core">
        <RubiSprite state={SPRITE_STATE[state]} size={spriteSize} />
      </span>
    </div>
  );
}
