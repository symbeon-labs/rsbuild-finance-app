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

/* Expressão do rosto por estado */
type Expression = {
  eyeScaleY: number;      // 1 = aberto, 0.15 = fechado (blink forçado)
  eyeSpread: number;      // distância entre os olhos
  eyeGlow: number;        // intensidade do glow dos olhos
  mouth: "smile" | "grin" | "flat" | "o" | "wavy" | "smirk" | "open";
  tilt?: number;          // inclinação da cabeça em graus
  accessory?: "none" | "bang" | "question" | "zzz" | "waves" | "sparkle";
};

const EXPRESSIONS: Record<PetAnimationState, Expression> = {
  idle:          { eyeScaleY: 1, eyeSpread: 24, eyeGlow: 0.85, mouth: "smile" },
  happy:         { eyeScaleY: 0.72, eyeSpread: 25, eyeGlow: 1,    mouth: "grin", accessory: "sparkle" },
  confident:     { eyeScaleY: 0.9,  eyeSpread: 23, eyeGlow: 0.9,  mouth: "smirk" },
  thinking:      { eyeScaleY: 0.85, eyeSpread: 22, eyeGlow: 0.7,  mouth: "flat", accessory: "question" },
  analyzing:     { eyeScaleY: 0.8,  eyeSpread: 21, eyeGlow: 0.95, mouth: "flat", accessory: "waves" },
  writing:       { eyeScaleY: 0.85, eyeSpread: 23, eyeGlow: 0.8,  mouth: "smile" },
  surprised:     { eyeScaleY: 1.25, eyeSpread: 20, eyeGlow: 1,    mouth: "o", accessory: "bang" },
  attention:     { eyeScaleY: 1.05, eyeSpread: 23, eyeGlow: 1,    mouth: "smile", accessory: "bang" },
  uncertain:     { eyeScaleY: 0.8,  eyeSpread: 26, eyeGlow: 0.6,  mouth: "wavy" },
  understanding: { eyeScaleY: 0.9,  eyeSpread: 24, eyeGlow: 0.9,  mouth: "smile" },
  executing:     { eyeScaleY: 0.85, eyeSpread: 23, eyeGlow: 0.95, mouth: "flat" },
  warning:       { eyeScaleY: 1.1,  eyeSpread: 22, eyeGlow: 1,    mouth: "flat", accessory: "bang" },
  error:         { eyeScaleY: 0.55, eyeSpread: 26, eyeGlow: 0.5,  mouth: "wavy" },
  offline:       { eyeScaleY: 0.6,  eyeSpread: 24, eyeGlow: 0.25, mouth: "flat", accessory: "zzz" },
  sleeping:      { eyeScaleY: 0.12, eyeSpread: 24, eyeGlow: 0.2,  mouth: "smile", accessory: "zzz" },
  listening:     { eyeScaleY: 0.95, eyeSpread: 23, eyeGlow: 0.95, mouth: "smile", accessory: "waves", tilt: -6 },
  speaking:      { eyeScaleY: 0.9,  eyeSpread: 24, eyeGlow: 0.95, mouth: "open" },
  processing:    { eyeScaleY: 0.8,  eyeSpread: 22, eyeGlow: 1,    mouth: "flat", accessory: "waves" }
};

function Mouth({ kind }: { kind: Expression["mouth"] }) {
  switch (kind) {
    case "grin":
      return <path d="M34 62 Q48 74 62 62 Q48 68 34 62 Z" fill="#0c0d0f" stroke="#C6B8B0" strokeWidth="1.6" strokeLinejoin="round" />;
    case "smirk":
      return <path d="M36 63 Q50 68 60 60" fill="none" stroke="#C6B8B0" strokeWidth="2.2" strokeLinecap="round" />;
    case "flat":
      return <path d="M38 64 L58 64" stroke="#C6B8B0" strokeWidth="2.2" strokeLinecap="round" />;
    case "o":
      return <ellipse cx="48" cy="65" rx="5" ry="6.5" fill="#0c0d0f" stroke="#C6B8B0" strokeWidth="1.6" />;
    case "wavy":
      return <path d="M36 64 q4 -4 8 0 q4 4 8 0 q4 -4 8 0 q4 4 8 0" fill="none" stroke="#C6B8B0" strokeWidth="2" strokeLinecap="round" />;
    case "open":
      return <ellipse cx="48" cy="65" rx="6" ry="7.5" fill="#0c0d0f" stroke="#C6B8B0" strokeWidth="1.6" />;
    default:
      return <path d="M36 61 Q48 70 60 61" fill="none" stroke="#C6B8B0" strokeWidth="2.2" strokeLinecap="round" />;
  }
}

function Accessory({ kind }: { kind: NonNullable<Expression["accessory"]> }) {
  switch (kind) {
    case "bang":
      return (
        <g className="pet-accessory">
          <circle cx="78" cy="14" r="9" fill="#B5583C" />
          <rect x="76.4" y="8" width="3.2" height="8" rx="1.6" fill="#fff" />
          <circle cx="78" cy="20.5" r="1.7" fill="#fff" />
        </g>
      );
    case "question":
      return (
        <g className="pet-accessory" fill="none" stroke="#C6B8B0" strokeWidth="2.4" strokeLinecap="round">
          <path d="M76 20 a7 7 0 1 1 -1.5 4.6" />
          <circle cx="76" cy="27.5" r="1.4" fill="#C6B8B0" stroke="none" />
        </g>
      );
    case "zzz":
      return (
        <g className="pet-accessory" fill="#8F8981" fontFamily="inherit">
          <text x="70" y="16" fontSize="11" fontWeight="700">z</text>
          <text x="78" y="9" fontSize="14" fontWeight="700">Z</text>
          <text x="86" y="3" fontSize="18" fontWeight="700">Z</text>
        </g>
      );
    case "waves":
      return (
        <g className="pet-accessory" fill="none" stroke="#B5583C" strokeWidth="2" strokeLinecap="round">
          <path d="M8 44 q-4 6 0 12" />
          <path d="M4 38 q-7 12 0 24" opacity="0.6" />
        </g>
      );
    case "sparkle":
      return (
        <g className="pet-accessory" fill="#FFD700">
          <path d="M80 8 l1.8 4.2 4.2 1.8 -4.2 1.8 -1.8 4.2 -1.8 -4.2 -4.2 -1.8 4.2 -1.8 Z" />
          <path d="M14 12 l1.2 2.8 2.8 1.2 -2.8 1.2 -1.2 2.8 -1.2 -2.8 -2.8 -1.2 2.8 -1.2 Z" opacity="0.8" />
        </g>
      );
    default:
      return null;
  }
}

export function PetAvatar({ state, size = 76 }: PetAvatarProps) {
  const expr = EXPRESSIONS[state] ?? EXPRESSIONS.idle;
  const eyeCy = 45;
  const eyeRx = 6.5;
  const eyeRy = 9.5 * expr.eyeScaleY;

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
        .pet-breathe { animation: pet-breathe 3.2s ease-in-out infinite; transform-origin: 48px 58px; transform-box: view-box; }
        .pet-eye { transform-box: fill-box; transform-origin: center; animation: pet-blink 4.2s ease-in-out infinite; }
        .pet-eye-r { animation-delay: 0.05s; }
        .pet-accessory { animation: pet-float 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .pet-head { transition: transform 0.35s cubic-bezier(0.34,1.56,0.64,1); }
        @keyframes pet-breathe {
          0%, 100% { transform: scale(1, 1); }
          50% { transform: scale(1.015, 0.985); }
        }
        @keyframes pet-blink {
          0%, 91%, 100% { transform: scaleY(1); }
          94%, 96% { transform: scaleY(0.08); }
        }
        @keyframes pet-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-2.5px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .pet-breathe, .pet-eye, .pet-accessory { animation: none; }
        }
      `}</style>

      <g className="pet-breathe">
        <g
          className="pet-head"
          style={{ transform: expr.tilt ? `rotate(${expr.tilt}deg)` : undefined, transformOrigin: "48px 60px" }}
        >
          {/* Antenna */}
          <line x1="48" y1="16" x2="48" y2="8" stroke="#3A3D42" strokeWidth="3" strokeLinecap="round" />
          <circle cx="48" cy="7" r="4" fill="#B5583C">
            <animate attributeName="opacity" values="1;0.55;1" dur="2.2s" repeatCount="indefinite" />
          </circle>

          {/* Body */}
          <rect x="14" y="16" width="68" height="62" rx="22" fill="url(#petBody)" stroke="#3A3D42" strokeWidth="1.5" />
          {/* Side accents */}
          <rect x="17" y="30" width="5" height="34" rx="2.5" fill="#B5583C" opacity="0.85" />
          <rect x="74" y="30" width="5" height="34" rx="2.5" fill="#B5583C" opacity="0.85" />

          {/* Visor / face screen */}
          <rect x="21" y="27" width="54" height="42" rx="16" fill="#101114" stroke="#2E3036" strokeWidth="1" />

          {/* Eyes */}
          <g
            className="pet-eye"
            style={{ transform: `translateX(${-expr.eyeSpread / 2}px) scaleY(${expr.eyeScaleY / 0.9})` }}
          >
            <ellipse
              cx={48 - expr.eyeSpread / 2}
              cy={eyeCy}
              rx={eyeRx}
              ry={eyeRy}
              fill="#FFC978"
              opacity={expr.eyeGlow}
              style={{ filter: `drop-shadow(0 0 ${4 * expr.eyeGlow}px rgba(255,201,120,0.9))` }}
            />
          </g>
          <g
            className="pet-eye pet-eye-r"
            style={{ transform: `translateX(${expr.eyeSpread / 2}px) scaleY(${expr.eyeScaleY / 0.9})` }}
          >
            <ellipse
              cx={48 + expr.eyeSpread / 2}
              cy={eyeCy}
              rx={eyeRx}
              ry={eyeRy}
              fill="#FFC978"
              opacity={expr.eyeGlow}
              style={{ filter: `drop-shadow(0 0 ${4 * expr.eyeGlow}px rgba(255,201,120,0.9))` }}
            />
          </g>

          {/* Mouth */}
          <Mouth kind={expr.mouth} />

          {/* Feet */}
          <ellipse cx="36" cy="82" rx="8" ry="4.5" fill="#3A3D42" />
          <ellipse cx="60" cy="82" rx="8" ry="4.5" fill="#3A3D42" />

          {expr.accessory && expr.accessory !== "none" && <Accessory kind={expr.accessory} />}
        </g>
      </g>

      <defs>
        <linearGradient id="petBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2E3036" />
          <stop offset="55%" stopColor="#232529" />
          <stop offset="100%" stopColor="#1B1C1F" />
        </linearGradient>
      </defs>
    </svg>
  );
}
