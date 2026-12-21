"use client";

export type RubiPresenceState = "observando" | "pensando" | "propondo" | "aguardando" | "concluido";

const STATE_LABEL: Record<RubiPresenceState, string> = {
  observando: "Observando a operação",
  pensando: "Pensando",
  propondo: "Propondo próximo passo",
  aguardando: "Aguardando sua aprovação",
  concluido: "Concluído"
};

// Olhos âmbar por estado: escala vertical e brilho mudam, sem fingir execução.
const EYE: Record<RubiPresenceState, { sy: number; glow: number }> = {
  observando: { sy: 1, glow: 0.55 },
  pensando: { sy: 0.55, glow: 0.8 },
  propondo: { sy: 1.15, glow: 1 },
  aguardando: { sy: 0.35, glow: 0.45 },
  concluido: { sy: 0.7, glow: 0.9 }
};

/**
 * Rubi leve em SVG/CSS, traduzida da arte de referência da Central de
 * Comandos: silhueta gota/capuz facetado, núcleo negro dominante, dois
 * olhos âmbar ovais, anéis orbitais finos e plataforma circular.
 * Sem Three.js e sem asset externo.
 */
export function RubiPresence({ state = "observando", size = 120 }: { state?: RubiPresenceState; size?: number }) {
  const eye = EYE[state];
  return (
    <div className="rubi-presence" role="img" aria-label={`Rubi — ${STATE_LABEL[state]}`} style={{ width: size, height: size }}>
      <style>{`
        .rubi-presence{position:relative;display:grid;place-items:center;flex:none;animation:rubi-arrive-central 560ms cubic-bezier(.22,.8,.28,1)}
        .rubi-presence svg{width:100%;height:100%;overflow:visible;animation:rubi-float 5s ease-in-out infinite}
        .rubi-presence .rubi-glow{animation:rubi-pulse 3.2s ease-in-out infinite;transform-origin:center}
        .rubi-presence .rubi-eye{animation:rubi-blink 6s ease-in-out infinite;transform-origin:center;transform-box:fill-box}
        .rubi-presence .rubi-ring{animation:rubi-spin 24s linear infinite;transform-origin:center;transform-box:fill-box}
        .rubi-presence .rubi-ring2{animation:rubi-spin-rev 32s linear infinite;transform-origin:center;transform-box:fill-box}
        @keyframes rubi-arrive-central{from{opacity:0;transform:translate(18vw,18vh) scale(.55)}to{opacity:1;transform:translate(0,0) scale(1)}}
        @keyframes rubi-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
        @keyframes rubi-pulse{0%,100%{opacity:.45}50%{opacity:.9}}
        @keyframes rubi-blink{0%,92%,100%{scale:1 1}95%{scale:1 .15}}
        @keyframes rubi-spin{to{rotate:360deg}}
        @keyframes rubi-spin-rev{to{rotate:-360deg}}
        @media (prefers-reduced-motion: reduce){.rubi-presence{animation:none}.rubi-presence svg,.rubi-presence .rubi-glow,.rubi-presence .rubi-eye,.rubi-presence .rubi-ring,.rubi-presence .rubi-ring2{animation:none}}
      `}</style>
      <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        {/* plataforma circular de comando */}
        <ellipse className="rubi-glow" cx="60" cy="104" rx="34" ry="8" fill="rgba(225,29,72,.30)" />
        <ellipse cx="60" cy="103" rx="30" ry="6.5" fill="none" stroke="rgba(245,165,36,.55)" strokeWidth="1.2" />
        <ellipse cx="60" cy="103" rx="20" ry="4.2" fill="none" stroke="rgba(251,113,133,.5)" strokeWidth="1" />
        {/* anéis orbitais finos */}
        <g className="rubi-ring">
          <ellipse cx="60" cy="58" rx="52" ry="16" fill="none" stroke="rgba(251,113,133,.45)" strokeWidth="1" strokeDasharray="3 5" transform="rotate(-14 60 58)" />
          <circle cx="108" cy="46" r="2.6" fill="#fb7185" />
        </g>
        <g className="rubi-ring2">
          <ellipse cx="60" cy="58" rx="56" ry="20" fill="none" stroke="rgba(245,165,36,.35)" strokeWidth="1" strokeDasharray="2 6" transform="rotate(12 60 58)" />
          <circle cx="10" cy="70" r="2.2" fill="#f5a524" />
        </g>
        {/* silhueta gota/capuz facetado */}
        <path d="M60 6 C78 24 92 42 90 64 C88 84 76 98 60 98 C44 98 32 84 30 64 C28 42 42 24 60 6 Z" fill="#7a1226" />
        <path d="M60 6 C78 24 92 42 90 64 C89 74 85 84 78 90 L60 58 Z" fill="#e11d48" opacity=".85" />
        <path d="M60 6 C42 24 28 42 30 64 C31 74 35 84 42 90 L60 58 Z" fill="#9f1239" />
        <path d="M42 90 L78 90 C72 95 66 98 60 98 C54 98 48 95 42 90 Z" fill="#4c0519" />
        {/* núcleo negro dominante */}
        <ellipse cx="60" cy="64" rx="21" ry="24" fill="#150a10" />
        <ellipse cx="60" cy="64" rx="21" ry="24" fill="none" stroke="rgba(251,113,133,.35)" strokeWidth="1" />
        {/* olhos âmbar ovais grandes */}
        <ellipse cx="52" cy="62" rx="6" ry="8" fill="#f5a524" opacity={eye.glow * 0.35} />
        <ellipse cx="68" cy="62" rx="6" ry="8" fill="#f5a524" opacity={eye.glow * 0.35} />
        <ellipse className="rubi-eye" cx="52" cy="62" rx="3.6" ry={5.6 * eye.sy} fill="#f5a524" />
        <ellipse className="rubi-eye" cx="68" cy="62" rx="3.6" ry={5.6 * eye.sy} fill="#f5a524" />
      </svg>
    </div>
  );
}
