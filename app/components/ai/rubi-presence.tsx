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
 * mesmo núcleo circular, mesma silhueta, mesmos padrões de olhos e de
 * animação (RubiSprite). Aqui ela só está maior, encaixada num cristal
 * rubi mais detalhado ao redor. Nada de personagem redesenhada.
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

  const spriteSize = Math.round(size * 0.62);
  return (
    <div
      ref={ref}
      className={`rubi-presence${paused ? " is-paused" : ""}`}
      role="img"
      aria-label={`Rubi — ${STATE_LABEL[state]}`}
      style={{ width: size, height: size }}
    >
      {/* Cristal rubi detalhado onde ela se encaixa: estático, sem
          animação própria — quem anima é a Rubi, como no botão. */}
      <svg className="rubi-crystal" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <ellipse cx="60" cy="106" rx="32" ry="6" fill="rgba(225,29,72,.18)" />
        <ellipse cx="60" cy="105" rx="28" ry="5" fill="none" stroke="rgba(245,165,36,.5)" strokeWidth="1.1" />
        <ellipse cx="60" cy="105" rx="18" ry="3.4" fill="none" stroke="rgba(251,113,133,.45)" strokeWidth="1" />
        <ellipse cx="60" cy="58" rx="54" ry="17" fill="none" stroke="rgba(251,113,133,.4)" strokeWidth="1" strokeDasharray="3 5" transform="rotate(-14 60 58)" />
        <ellipse cx="60" cy="58" rx="57" ry="20" fill="none" stroke="rgba(245,165,36,.3)" strokeWidth="1" strokeDasharray="2 6" transform="rotate(12 60 58)" />
        {/* gota/capuz facetado */}
        <path d="M60 4 C79 23 94 42 92 65 C90 86 77 101 60 101 C43 101 30 86 28 65 C26 42 41 23 60 4 Z" fill="#7a1226" />
        <path d="M60 4 C79 23 94 42 92 65 C91 76 86 87 79 93 L60 56 Z" fill="#e11d48" opacity=".88" />
        <path d="M60 4 C41 23 26 42 28 65 C29 76 34 87 41 93 L60 56 Z" fill="#9f1239" />
        <path d="M60 4 L60 56 L41 93 C34 87 29 76 28 65 C26 42 41 23 60 4 Z" fill="#be123c" opacity=".55" />
        <path d="M41 93 L79 93 C73 98 67 101 60 101 C53 101 47 98 41 93 Z" fill="#4c0519" />
        <path d="M60 4 C68 14 76 26 81 39 L60 56 Z" fill="#fb7185" opacity=".5" />
        <path d="M60 4 C52 14 44 26 39 39 L60 56 Z" fill="#881337" opacity=".6" />
        <circle cx="108" cy="45" r="2.4" fill="#fb7185" />
        <circle cx="11" cy="71" r="2" fill="#f5a524" />
      </svg>
      <span className="rubi-presence-core">
        <RubiSprite state={SPRITE_STATE[state]} size={spriteSize} />
      </span>
    </div>
  );
}
