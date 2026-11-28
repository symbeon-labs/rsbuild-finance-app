"use client";

export type PetAnimationState =
  | "idle"
  | "happy"
  | "confident"
  | "thinking"
  | "analyzing"
  | "writing"
  | "surprised"
  | "attention"
  | "uncertain"
  | "understanding"
  | "executing"
  | "warning"
  | "error"
  | "offline"
  | "sleeping"
  | "listening"
  | "speaking"
  | "processing";

interface PetAvatarProps {
  state: PetAnimationState;
  size?: number;
}

/* Expressão do rosto por estado — minimalista */
type Expression = {
  eyeScaleY: number;
  eyeSpread: number;
  eyeGlow: number;
  mouth: "smile" | "grin" | "flat" | "o" | "wavy" | "smirk" | "open";
  accessory?: "none" | "bang" | "question" | "zzz" | "waves" | "sparkle";
};

const EXPRESSIONS: Record<PetAnimationState, Expression> = {
  idle:          { eyeScaleY: 1,    eyeSpread: 22, eyeGlow: 0.9,  mouth: "smile" },
  happy:         { eyeScaleY: 0.7,  eyeSpread: 23, eyeGlow: 1,    mouth: "grin", accessory: "sparkle" },
  confident:     { eyeScaleY: 0.9,  eyeSpread: 21, eyeGlow: 0.9,  mouth: "smirk" },
  thinking:      { eyeScaleY: 0.85, eyeSpread: 20, eyeGlow: 0.7,  mouth: "flat", accessory: "question" },
  analyzing:     { eyeScaleY: 0.8,  eyeSpread: 19, eyeGlow: 0.95, mouth: "flat", accessory: "waves" },
  writing:       { eyeScaleY: 0.85, eyeSpread: 21, eyeGlow: 0.8,  mouth: "smile" },
  surprised:     { eyeScaleY: 1.3,  eyeSpread: 18, eyeGlow: 1,    mouth: "o", accessory: "bang" },
  attention:     { eyeScaleY: 1.05, eyeSpread: 21, eyeGlow: 1,    mouth: "smile", accessory: "bang" },
  uncertain:     { eyeScaleY: 0.8,  eyeSpread: 24, eyeGlow: 0.6,  mouth: "wavy" },
  understanding: { eyeScaleY: 0.9,  eyeSpread: 22, eyeGlow: 0.9,  mouth: "smile" },
  executing:     { eyeScaleY: 0.85, eyeSpread: 21, eyeGlow: 0.95, mouth: "flat" },
  warning:       { eyeScaleY: 1.1,  eyeSpread: 20, eyeGlow: 1,    mouth: "flat", accessory: "bang" },
  error:         { eyeScaleY: 0.5,  eyeSpread: 24, eyeGlow: 0.5,  mouth: "wavy" },
  offline:       { eyeScaleY: 0.55, eyeSpread: 22, eyeGlow: 0.25, mouth: "flat", accessory: "zzz" },
  sleeping:      { eyeScaleY: 0.1,  eyeSpread: 22, eyeGlow: 0.2,  mouth: "smile", accessory: "zzz" },
  listening:     { eyeScaleY: 0.95, eyeSpread: 21, eyeGlow: 0.95, mouth: "smile", accessory: "waves" },
  speaking:      { eyeScaleY: 0.9,  eyeSpread: 22, eyeGlow: 0.95, mouth: "open" },
  processing:    { eyeScaleY: 0.8,  eyeSpread: 20, eyeGlow: 1,    mouth: "flat", accessory: "waves" }
};

function Mouth({ kind }: { kind: Expression["mouth"] }) {
  switch (kind) {
    case "grin":
      return <path d="M36 62 Q48 73 60 62 Q48 67 36 62 Z" fill="#0B0C0E" stroke="#C6B8B0" strokeWidth="1.5" strokeLinejoin="round" />;
    case "smirk":
      return <path d="M38 63 Q50 67 58 60" fill="none" stroke="#C6B8B0" strokeWidth="2" strokeLinecap="round" />;
    case "flat":
      return <path d="M40 64 L56 64" stroke="#C6B8B0" strokeWidth="2" strokeLinecap="round" />;
    case "o":
      return <ellipse cx="48" cy="65" rx="4.5" ry="6" fill="#0B0C0E" stroke="#C6B8B0" strokeWidth="1.5" />;
    case "wavy":
      return <path d="M38 64 q3.5 -3.5 7 0 q3.5 3.5 7 0 q3.5 -3.5 7 0 q3.5 3.5 7 0" fill="none" stroke="#C6B8B0" strokeWidth="1.8" strokeLinecap="round" />;
    case "open":
      return <ellipse cx="48" cy="65" rx="5.5" ry="7" fill="#0B0C0E" stroke="#C6B8B0" strokeWidth="1.5" />;
    default:
      return <path d="M38 61 Q48 69 58 61" fill="none" stroke="#C6B8B0" strokeWidth="2" strokeLinecap="round" />;
  }
}

function Accessory({ kind }: { kind: NonNullable<Expression["accessory"]> }) {
  switch (kind) {
    case "bang":
      return (
        <g className="pet-accessory">
          <circle cx="76" cy="15" r="8" fill="#B5583C" />
          <rect x="74.6" y="9.5" width="2.8" height="7" rx="1.4" fill="#fff" />
          <circle cx="76" cy="20.5" r="1.5" fill="#fff" />
        </g>
      );
    case "question":
      return (
        <g className="pet-accessory" fill="none" stroke="#C6B8B0" strokeWidth="2.2" strokeLinecap="round">
          <path d="M74 21 a6.5 6.5 0 1 1 -1.4 4.2" />
          <circle cx="74" cy="27.5" r="1.3" fill="#C6B8B0" stroke="none" />
        </g>
      );
    case "zzz":
      return (
        <g className="pet-accessory" fill="#8F8981" fontWeight="700">
          <text x="70" y="17" fontSize="10">z</text>
          <text x="78" y="10" fontSize="13">Z</text>
          <text x="85" y="4" fontSize="16">Z</text>
        </g>
      );
    case "waves":
      return (
        <g className="pet-accessory" fill="none" stroke="#B5583C" strokeWidth="1.8" strokeLinecap="round">
          <path d="M10 44 q-3.5 6 0 12" />
          <path d="M5 37 q-6 13 0 26" opacity="0.55" />
        </g>
      );
    case "sparkle":
      return (
        <g className="pet-accessory" fill="#FFD700">
          <path d="M78 9 l1.6 3.8 3.8 1.6 -3.8 1.6 -1.6 3.8 -1.6 -3.8 -3.8 -1.6 3.8 -1.6 Z" />
          <path d="M16 11 l1.1 2.6 2.6 1.1 -2.6 1.1 -1.1 2.6 -1.1 -2.6 -2.6 -1.1 2.6 -1.1 Z" opacity="0.8" />
        </g>
      );
    default:
      return null;
  }
}

export function PetAvatar({ state, size = 76 }: PetAvatarProps) {
  const expr = EXPRESSIONS[state] ?? EXPRESSIONS.idle;
  const eyeCy = 46;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      role="img"
      aria-label="Assistente RSBUILD"
      style={{ display: "block", overflow: "visible" }}
    >
      <style>{`
        .pet-breathe { animation: pet-breathe 3.4s ease-in-out infinite; transform-origin: 48px 56px; transform-box: view-box; }
        .pet-eye-pos { transform-box: fill-box; transform-origin: center; }
        .pet-eye { transform-box: fill-box; transform-origin: center; animation: pet-blink 4.4s ease-in-out infinite; }
        .pet-accessory { animation: pet-float 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        @keyframes pet-breathe {
          0%, 100% { transform: scale(1, 1); }
          50% { transform: scale(1.02, 0.98); }
        }
        @keyframes pet-blink {
          0%, 90%, 100% { transform: scaleY(1); }
          93%, 95.5% { transform: scaleY(0.08); }
        }
        @keyframes pet-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-2px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .pet-breathe, .pet-eye, .pet-accessory { animation: none; }
        }
      `}</style>

      <g className="pet-breathe">
        {/* Corpo: blob arredondado simples */}
        <path
          d="M48 10 C70 10 84 26 84 48 C84 70 70 86 48 86 C26 86 12 70 12 48 C12 26 26 10 48 10 Z"
          fill="url(#petBody)"
          stroke="#33363B"
          strokeWidth="1.5"
        />
        {/* Brilho superior sutil */}
        <ellipse cx="48" cy="22" rx="26" ry="9" fill="#FFFFFF" opacity="0.05" />

        {/* Olhos — posição/expressão no grupo externo, piscar no interno
            (evita que a animação sobrescreva o transform da expressão) */}
        <g className="pet-eye-pos" style={{ transform: `translateX(${-expr.eyeSpread / 2}px) scaleY(${Math.max(0.1, expr.eyeScaleY)})` }}>
          <g className="pet-eye">
            <ellipse
              cx={48 - expr.eyeSpread / 2}
              cy={eyeCy}
              rx="6"
              ry="8.5"
              fill="#FFC978"
              opacity={expr.eyeGlow}
              style={{ filter: `drop-shadow(0 0 ${4 * expr.eyeGlow}px rgba(255,201,120,0.85))` }}
            />
          </g>
        </g>
        <g className="pet-eye-pos" style={{ transform: `translateX(${expr.eyeSpread / 2}px) scaleY(${Math.max(0.1, expr.eyeScaleY)})` }}>
          <g className="pet-eye">
            <ellipse
              cx={48 + expr.eyeSpread / 2}
              cy={eyeCy}
              rx="6"
              ry="8.5"
              fill="#FFC978"
              opacity={expr.eyeGlow}
              style={{ filter: `drop-shadow(0 0 ${4 * expr.eyeGlow}px rgba(255,201,120,0.85))` }}
            />
          </g>
        </g>

        {/* Boca */}
        <Mouth kind={expr.mouth} />

        {expr.accessory && expr.accessory !== "none" && <Accessory kind={expr.accessory} />}
      </g>

      <defs>
        <radialGradient id="petBody" cx="0.5" cy="0.35" r="0.9">
          <stop offset="0%" stopColor="#2E3036" />
          <stop offset="60%" stopColor="#222429" />
          <stop offset="100%" stopColor="#17181B" />
        </radialGradient>
      </defs>
    </svg>
  );
}
