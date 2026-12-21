"use client";

export type RubiPresenceState = "observando" | "pensando" | "propondo" | "aguardando" | "concluido";

const STATE_LABEL: Record<RubiPresenceState, string> = {
  observando: "Observando a operação",
  pensando: "Pensando",
  propondo: "Propondo próximo passo",
  aguardando: "Aguardando sua aprovação",
  concluido: "Concluído"
};

export function RubiPresence({ state = "observando", size = 120 }: { state?: RubiPresenceState; size?: number }) {
  return (
    <div className="rubi-presence" role="img" aria-label={`Rubi — ${STATE_LABEL[state]}`} style={{ width: size, height: size }}>
      <style>{`
        .rubi-presence{position:relative;display:grid;place-items:center;flex:none}
        .rubi-presence svg{width:100%;height:100%;overflow:visible;animation:rubi-float 5s ease-in-out infinite}
        .rubi-presence .rubi-glow{animation:rubi-pulse 3.2s ease-in-out infinite;transform-origin:center}
        .rubi-presence .rubi-eye{animation:rubi-blink 6s ease-in-out infinite;transform-origin:center}
        @keyframes rubi-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
        @keyframes rubi-pulse{0%,100%{opacity:.45}50%{opacity:.9}}
        @keyframes rubi-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.15)}}
        @media (prefers-reduced-motion: reduce){.rubi-presence svg,.rubi-presence .rubi-glow,.rubi-presence .rubi-eye{animation:none}}
      `}</style>
      <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <ellipse className="rubi-glow" cx="60" cy="102" rx="30" ry="7" fill="rgba(181,88,60,.35)" />
        <polygon points="60,8 92,42 78,96 42,96 28,42" fill="#7a1f2b" />
        <polygon points="60,8 92,42 60,58" fill="#b02a3c" />
        <polygon points="60,8 28,42 60,58" fill="#8f2436" />
        <polygon points="28,42 42,96 60,58" fill="#5d1622" />
        <polygon points="92,42 78,96 60,58" fill="#6d1a29" />
        <polygon points="42,96 78,96 60,58" fill="#4a101b" />
        <circle cx="60" cy="62" r="17" fill="#12060a" />
        <ellipse className="rubi-eye" cx="53" cy="62" rx="3.4" ry="5" fill="#ffb84d" />
        <ellipse className="rubi-eye" cx="67" cy="62" rx="3.4" ry="5" fill="#ffb84d" />
      </svg>
    </div>
  );
}
