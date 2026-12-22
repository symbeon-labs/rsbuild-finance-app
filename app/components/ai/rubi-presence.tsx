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

  const spriteSize = Math.round(size * 0.58);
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
        <defs>
          <radialGradient id={`${uid}-rubi-crystal-glow`} cx="50%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#fb7185" stopOpacity=".34" />
            <stop offset="55%" stopColor="#e11d48" stopOpacity=".14" />
            <stop offset="100%" stopColor="#e11d48" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-rubi-facet-l`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fb7185" />
            <stop offset="55%" stopColor="#be123c" />
            <stop offset="100%" stopColor="#881337" />
          </linearGradient>
          <linearGradient id={`${uid}-rubi-facet-r`} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fda4af" />
            <stop offset="45%" stopColor="#e11d48" />
            <stop offset="100%" stopColor="#9f1239" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="58" r="56" fill={`url(#${uid}-rubi-crystal-glow)`} />
        {/* plataforma circular com anéis e raios gravados */}
        <ellipse cx="60" cy="107" rx="36" ry="7" fill="rgba(225,29,72,.20)" />
        <ellipse cx="60" cy="106" rx="32" ry="6" fill="none" stroke="rgba(245,165,36,.55)" strokeWidth="1.1" />
        <ellipse cx="60" cy="106" rx="24" ry="4.4" fill="none" stroke="rgba(251,113,133,.5)" strokeWidth="1" />
        <ellipse cx="60" cy="106" rx="15" ry="2.8" fill="none" stroke="rgba(247,234,217,.35)" strokeWidth=".8" />
        <path d="M28 106h64M36 103.5l48 5M36 108.5l48-5" stroke="rgba(245,165,36,.28)" strokeWidth=".8" />
        {/* dois anéis orbitais */}
        <ellipse cx="60" cy="58" rx="55" ry="17" fill="none" stroke="rgba(251,113,133,.5)" strokeWidth="1" strokeDasharray="3 5" transform="rotate(-14 60 58)" />
        <ellipse cx="60" cy="58" rx="58" ry="21" fill="none" stroke="rgba(245,165,36,.38)" strokeWidth="1" strokeDasharray="2 6" transform="rotate(12 60 58)" />
        {/* cristal gota/capuz facetado onde ela se encaixa */}
        <path d="M60 2 C80 22 95 42 93 66 C91 88 77 103 60 103 C43 103 29 88 27 66 C25 42 40 22 60 2 Z" fill="rgba(225,29,72,.10)" stroke="rgba(251,113,133,.45)" strokeWidth="1.2" />
        <path d="M60 2 C80 22 95 42 93 66 C92 78 87 89 80 95 L60 54 Z" fill={`url(#${uid}-rubi-facet-r)`} opacity=".28" />
        <path d="M60 2 C40 22 25 42 27 66 C28 78 33 89 40 95 L60 54 Z" fill={`url(#${uid}-rubi-facet-l)`} opacity=".22" />
        <path d="M60 2 L60 54 L40 95 C33 89 28 78 27 66 C25 42 40 22 60 2 Z" fill="#be123c" opacity=".14" />
        <path d="M60 2 C69 13 77 25 83 38 L60 54 Z" fill="#fecdd3" opacity=".20" />
        <path d="M60 2 C51 13 43 25 37 38 L60 54 Z" fill="#881337" opacity=".18" />
        <path d="M37 38 L60 54 L83 38 L80 95 L40 95 Z" fill="#e11d48" opacity=".07" />
        <path d="M40 95 L80 95 C74 100 67 103 60 103 C53 103 46 100 40 95 Z" fill="rgba(76,5,25,.55)" />
        <path d="M60 2 C80 22 95 42 93 66" fill="none" stroke="rgba(254,205,211,.75)" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M48 16 C42 24 37 33 34 43" fill="none" stroke="rgba(254,205,211,.5)" strokeWidth="2" strokeLinecap="round" />
        <circle cx="110" cy="44" r="2.6" fill="#fb7185" />
        <circle cx="9" cy="72" r="2.2" fill="#f5a524" />
        <path d="M98 24l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1Z" fill="#f7ead9" opacity=".8" />
        <path d="M20 30l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" fill="#f5a524" opacity=".8" />
      </svg>
      <span className="rubi-presence-core">
        <RubiSprite state={SPRITE_STATE[state]} size={spriteSize} />
      </span>
    </div>
  );
}
