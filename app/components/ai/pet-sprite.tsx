"use client";

import { forwardRef, useId } from "react";
import type { AssistantState, RubiExpression } from "@/lib/assistant-motion";
import { useRubiGaze } from "@/app/components/ai/use-rubi-gaze";

interface RubiSpriteProps {
  state: AssistantState;
  /** Expressão canônica; quando presente, manda no rosto em qualquer superfície. */
  expression?: RubiExpression;
  className?: string;
  /** Tamanho em px. O padrão é o do botão flutuante; na Central é a
   * mesma Rubi, apenas maior. */
  size?: number;
}

/* Proporção original contida: olho aberto 6,8×11,2 no viewBox 96
   (antes 8,2×13,6); mesma Rubi em Central, botão e galeria. */
const EYE_LEFT = { cx: 34, cy: 47 };
const EYE_RIGHT = { cx: 62, cy: 47 };

const SPIN_DOTS = Array.from({ length: 8 }, (_, index) => {
  const angle = -Math.PI / 2 + (index / 8) * Math.PI * 2;
  const radius = 12.5;
  return {
    cx: Number((48 + Math.cos(angle) * radius).toFixed(2)),
    cy: Number((48 + Math.sin(angle) * radius).toFixed(2)),
    r: Number((1.65 + (index % 4) * 0.28).toFixed(2)),
    opacity: Number((0.25 + (index / 7) * 0.75).toFixed(2))
  };
});

function Eye({
  side
}: {
  side: "l" | "r";
}) {
  const { cx, cy } = side === "l" ? EYE_LEFT : EYE_RIGHT;

  return (
    <g className={`rs-rubi-eye-slot rs-rubi-eye-${side}`} transform={`translate(${cx} ${cy})`}>
      <g className="rs-rubi-eye-gaze">
        <g className="rs-rubi-eye-mood">
          <g className="rs-rubi-eye-scale">
            <g className="rs-rubi-eye-blink">
              <path className="rs-rubi-eyes-joy" d="M -6.6 1.8 C -4.1 -3.5 4.1 -3.5 6.6 1.8" />
              <path className="rs-rubi-eyes-soft" d="M -6.2 -1.7 C -3.7 3 3.7 3 6.2 -1.7" />
              <path className="rs-rubi-eyes-calm" d="M -5.8 1 C -3.3 -1.8 3.3 -1.8 5.8 1" />
              <g className="rs-rubi-eyes-open">
                <rect x="-3.4" y="-5.6" width="6.8" height="11.2" rx="3.4" />
                <ellipse cx="-0.9" cy="-1.9" rx="0.9" ry="1.15" fill="#FFFFFF" opacity="0.85" />
              </g>
              <g className="rs-rubi-eyes-wide">
                <ellipse rx="5.1" ry="7.4" />
                <ellipse rx="6.4" ry="8.7" fill="none" stroke="#F0C2A4" strokeWidth="1.5" opacity="0.7" />
                <circle cx="-1.2" cy="-2.1" r="1.15" fill="#FFFFFF" opacity="0.9" />
              </g>
              <path className="rs-rubi-eyes-shut" d="M -6.2 -0.8 Q 0 2.6 6.2 -0.8" />
              <rect className="rs-rubi-eyes-flat" x="-6.4" y="-1.15" width="12.8" height="2.3" rx="1.15" />
              <g className="rs-rubi-eyes-bar">
                <rect className="rs-rubi-bar-track" x="-6.3" y="-2.15" width="12.6" height="4.3" rx="2.15" />
                <rect className="rs-rubi-bar-fill" x="-6.3" y="-2.15" width="12.6" height="4.3" rx="2.15" />
              </g>
              <g className="rs-rubi-eyes-scan">
                <ellipse className="rs-rubi-scan-ring" rx="5.3" ry="7.1" />
                <line className="rs-rubi-scan-line" x1="-5.3" y1="0" x2="5.3" y2="0" />
              </g>
              <g className="rs-rubi-eyes-x">
                <path d="M-4.5 -4.5L4.5 4.5" />
                <path d="M4.5 -4.5L-4.5 4.5" />
              </g>
            </g>
          </g>
        </g>
        <g className="rs-rubi-lid">
          <path d="M -6.8 -0.3 Q 0 1.9 6.8 -0.3" />
        </g>
      </g>
    </g>
  );
}

function Glyphs() {
  return (
    <g className="rs-rubi-glyphs" fill="none" stroke="#FFF4EC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <g className="rs-rubi-glyph rs-rubi-glyph-dots" fill="#F0C2A4" stroke="none">
        <circle className="rs-rubi-dot" cx="40" cy="27.5" r="1.85" />
        <circle className="rs-rubi-dot" cx="48" cy="26" r="1.85" />
        <circle className="rs-rubi-dot" cx="56" cy="27.5" r="1.85" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-spin" fill="#FFF4EC" stroke="none">
        {SPIN_DOTS.map((dot) => (
          <circle key={`${dot.cx}-${dot.cy}`} cx={dot.cx} cy={dot.cy} r={dot.r} opacity={dot.opacity} />
        ))}
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-type" fill="#FFF4EC" stroke="none">
        <circle className="rs-rubi-dot" cx="36.5" cy="48" r="2.65" />
        <circle className="rs-rubi-dot" cx="48" cy="48" r="2.65" />
        <circle className="rs-rubi-dot" cx="59.5" cy="48" r="2.65" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-ask" transform="translate(61 17)">
        <path d="M2 5.2C2 2.4 4 1 6.5 1c2.4 0 4.2 1.4 4.2 3.5 0 1.8-1.3 2.7-2.8 3.4-.7.3-1.1.8-1.1 1.5" stroke="#F0C2A4" strokeWidth="2.1" />
        <circle cx="6.8" cy="12" r="1.25" fill="#F0C2A4" stroke="none" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-bang" transform="translate(64 17)">
        <circle cx="5.5" cy="7.5" r="7.5" fill="#B5583C" stroke="#FFF4EC" strokeWidth="1.3" />
        <path d="M5.5 3.6V8.2" stroke="#FFF8F4" strokeWidth="2.1" />
        <circle cx="5.5" cy="11.1" r="1.15" fill="#FFF8F4" stroke="none" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-surprise" transform="translate(65 16)">
        <path d="M1 8.5 3.6 1.5" stroke="#F0C2A4" strokeWidth="2.2" />
        <path d="M6.8 10.5 11.2 4.5" stroke="#F0C2A4" strokeWidth="2.2" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-code" transform="translate(33 39)">
        <path d="M8.5 2.5 2 9 8.5 15.5" strokeWidth="2.5" />
        <path d="M21.5 2.5 28 9 21.5 15.5" strokeWidth="2.5" />
        <path d="M17.2 1 12.8 17" stroke="#F0C2A4" strokeWidth="2.3" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-eq" transform="translate(33 36)">
        <line className="rs-rubi-wave" x1="3" y1="8" x2="3" y2="16" strokeWidth="2.6" />
        <line className="rs-rubi-wave" x1="9" y1="4" x2="9" y2="20" strokeWidth="2.6" />
        <line className="rs-rubi-wave" x1="15" y1="1" x2="15" y2="23" stroke="#F0C2A4" strokeWidth="2.8" />
        <line className="rs-rubi-wave" x1="21" y1="4" x2="21" y2="20" strokeWidth="2.6" />
        <line className="rs-rubi-wave" x1="27" y1="8" x2="27" y2="16" strokeWidth="2.6" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-waves" transform="translate(64 22)">
        <path className="rs-rubi-wave" d="M0.6 3.8c1.6 1.2 1.6 3.2 0 4.4" stroke="#F0C2A4" strokeWidth="1.9" />
        <path className="rs-rubi-wave" d="M4.2 1.8c2.4 1.9 2.4 5.3 0 7.2" stroke="#F0C2A4" strokeWidth="1.9" />
        <path className="rs-rubi-wave rs-rubi-wave-3" d="M7.8 0c3 2.5 3 6.8 0 9.3" stroke="#F0C2A4" strokeWidth="1.9" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-z" transform="translate(61 19)">
        <path d="M1 2H7.5L1 7.6H7.5" stroke="#F0C2A4" strokeWidth="1.9" />
        <path d="M9.5 -2H14.5L9.5 2.4H14.5" stroke="#F0C2A4" strokeWidth="1.6" />
      </g>
      <path
        className="rs-rubi-glyph rs-rubi-glyph-spark"
        d="M70 15.5 71.6 20 76.2 21.3 71.6 22.7 70 27.2 68.4 22.7 63.8 21.3 68.4 20Z"
        fill="#FFF4EC"
        stroke="#F0C2A4"
        strokeWidth="0.6"
      />
    </g>
  );
}

export function RubiSprite({ state, expression, className, size = 68 }: RubiSpriteProps) {
  const gradientId = useId().replace(/:/g, "");
  const bodyId = `${gradientId}-body`;
  const eyeId = `${gradientId}-eye`;

  return (
    <svg
      className={["rs-rubi", className].filter(Boolean).join(" ")}
      data-state={state}
      data-expression={expression}
      viewBox="0 0 96 96"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={bodyId} cx="40%" cy="34%" r="72%">
          <stop className="rs-rubi-body-stop-hi" offset="0%" stopColor="#2E3036" />
          <stop className="rs-rubi-body-stop-mid" offset="68%" stopColor="#232428" />
          <stop className="rs-rubi-body-stop-lo" offset="100%" stopColor="#17181B" />
        </radialGradient>
        <radialGradient id={eyeId} cx="38%" cy="34%" r="70%">
          <stop offset="0%" stopColor="#FBE6DC" />
          <stop offset="58%" stopColor="#E7A488" />
          <stop offset="100%" stopColor="#C2694A" />
        </radialGradient>
        <linearGradient id={`${gradientId}-rim`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop className="rs-rubi-rim-stop-hi" offset="0%" stopColor="#F0C2A4" stopOpacity="0.75" />
          <stop className="rs-rubi-rim-stop-mid" offset="45%" stopColor="#B5583C" stopOpacity="0.3" />
          <stop className="rs-rubi-rim-stop-lo" offset="100%" stopColor="#17181B" stopOpacity="0.05" />
        </linearGradient>
      </defs>

      <ellipse className="rs-rubi-shadow" cx="48" cy="88" rx="18" ry="3.1" />

      <g className="rs-rubi-tilt">
        <g className="rs-rubi-sway">
          <g className="rs-rubi-pirouette">
            <g className="rs-rubi-breathe">
              <circle className="rs-rubi-halo" cx="48" cy="48" r="33.2" />
              <circle className="rs-rubi-halo rs-rubi-halo-hot" cx="48" cy="48" r="33.6" />
              <circle className="rs-rubi-body" cx="48" cy="48" r="32" fill={`url(#${bodyId})`} />
              <circle cx="48" cy="48" r="30.5" fill="none" stroke={`url(#${gradientId}-rim)`} strokeWidth="1.4" opacity="0.8" />
              <ellipse cx="38" cy="28" rx="12" ry="6" fill="#FFFFFF" opacity="0.07" transform="rotate(-15 38 28)" />
              <g className="rs-rubi-face">
                <Eye side="l" />
                <Eye side="r" />
              </g>
              <Glyphs />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

interface RubiFaceButtonProps {
  state: AssistantState;
  expression?: RubiExpression;
  attention?: boolean;
  arriving?: boolean;
  urgent?: boolean;
  label: string;
  expanded?: boolean;
  controls?: string;
  badgeCount?: number;
  onClick?: () => void;
  onHoverChange?: (hovered: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
}

export const RubiFaceButton = forwardRef<HTMLButtonElement, RubiFaceButtonProps>(function RubiFaceButton({
  state,
  expression,
  attention = false,
  arriving = false,
  urgent = false,
  label,
  expanded = false,
  controls,
  badgeCount = 0,
  onClick,
  onHoverChange,
  onFocusChange
}, ref) {
  const badge = badgeCount > 9 ? "9+" : String(badgeCount);
  const gazeRef = useRubiGaze<HTMLButtonElement>();

  return (
    <button
      ref={(node) => {
        gazeRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) (ref as { current: HTMLButtonElement | null }).current = node;
      }}
      type="button"
      className={[
        "rs-rubi-button",
        attention ? "is-attention" : "",
        arriving ? "is-arriving" : "",
        urgent ? "is-urgent" : "",
        badgeCount > 0 ? "has-unread" : ""
      ].filter(Boolean).join(" ")}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
    >
      <span className="rs-rubi-ring" aria-hidden="true" />
      <span className="rs-rubi-ring rs-rubi-ring-outer" aria-hidden="true" />
      <RubiSprite state={state} expression={expression} />
      {badgeCount > 0 && <span className="rs-rubi-badge">{badge}</span>}
    </button>
  );
});
