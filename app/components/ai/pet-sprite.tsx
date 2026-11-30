"use client";

import { forwardRef, useId } from "react";
import type { AssistantState } from "@/lib/assistant-motion";

interface RubiSpriteProps {
  state: AssistantState;
  className?: string;
}

const EYE_LEFT = { cx: 33.4, cy: 42.6 };
const EYE_RIGHT = { cx: 62.6, cy: 42.6 };

const SPIN_DOTS = Array.from({ length: 8 }, (_, index) => {
  const angle = -Math.PI / 2 + (index / 8) * Math.PI * 2;
  const radius = 26.5;
  return {
    cx: Number((48 + Math.cos(angle) * radius).toFixed(2)),
    cy: Number((48 + Math.sin(angle) * radius).toFixed(2)),
    r: Number((1.85 + (index % 4) * 0.32).toFixed(2)),
    opacity: Number((0.3 + (index / 7) * 0.7).toFixed(2))
  };
});

function Eye({
  side,
  eyeId
}: {
  side: "l" | "r";
  eyeId: string;
}) {
  const { cx, cy } = side === "l" ? EYE_LEFT : EYE_RIGHT;

  return (
    <g className={`rs-rubi-eye-slot rs-rubi-eye-${side}`} transform={`translate(${cx} ${cy})`}>
      <g className="rs-rubi-eye-gaze">
        <g className="rs-rubi-eye-scale">
          <g className="rs-rubi-eye-blink">
            <g className="rs-rubi-eyes-open">
              <ellipse rx="9.6" ry="9.8" fill="#C2694A" opacity="0.1" />
              <ellipse rx="8.3" ry="8.4" fill={`url(#${eyeId})`} />
              <ellipse cx="-1.35" cy="-2.15" rx="1.55" ry="1.6" fill="#F4D5C8" opacity="0.42" />
            </g>
            <g className="rs-rubi-eyes-wide">
              <circle r="11.2" fill="#B5583C" opacity="0.12" />
              <circle r="10.4" fill="none" stroke="#F0C2A4" strokeWidth="2" />
              <circle r="4.15" fill={`url(#${eyeId})`} />
              <circle cx="-1.25" cy="-1.45" r="1.15" fill="#FFF8F4" opacity="0.85" />
            </g>
          </g>
        </g>
        <g className="rs-rubi-lid">
          <rect x="-9.1" y="-1.7" width="18.2" height="3.4" rx="1.7" />
        </g>
        <path className="rs-rubi-eyes-joy" d="M-10.6 2.4Q0 -8.2 10.6 2.4" />
        <path className="rs-rubi-eyes-soft" d="M-9.2 1.8Q0 -5.2 9.2 1.8" />
        <path className="rs-rubi-eyes-calm" d="M-7.6 1.4Q0 -3.4 7.6 1.4" />
        <rect className="rs-rubi-eyes-shut" x="-8.8" y="-1.45" width="17.6" height="2.9" rx="1.45" />
        <g className="rs-rubi-eyes-x">
          <path d="M-6.4 -6.4L6.4 6.4" />
          <path d="M6.4 -6.4L-6.4 6.4" />
        </g>
      </g>
    </g>
  );
}

function Glyphs() {
  return (
    <g className="rs-rubi-glyphs" fill="none" stroke="#F0C2A4" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
      <g className="rs-rubi-glyph rs-rubi-glyph-dots" fill="#F0C2A4" stroke="none">
        <circle className="rs-rubi-dot" cx="40" cy="29" r="2.15" />
        <circle className="rs-rubi-dot" cx="48" cy="27.4" r="2.15" />
        <circle className="rs-rubi-dot" cx="56" cy="29" r="2.15" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-spin" fill="#F0C2A4" stroke="none">
        {SPIN_DOTS.map((dot) => (
          <circle key={`${dot.cx}-${dot.cy}`} cx={dot.cx} cy={dot.cy} r={dot.r} opacity={dot.opacity} />
        ))}
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-type" fill="#F0C2A4" stroke="none">
        <circle className="rs-rubi-dot" cx="41" cy="67.5" r="2.05" />
        <circle className="rs-rubi-dot" cx="48" cy="67.5" r="2.05" />
        <circle className="rs-rubi-dot" cx="55" cy="67.5" r="2.05" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-ask" transform="translate(39.2 20)">
        <path d="M4 6.4C4 3.1 6.1 1.4 9 1.4c2.9 0 5 1.7 5 4.2 0 2.2-1.6 3.2-3.3 4.1-.8.4-1.3.9-1.3 1.7" />
        <circle cx="9.4" cy="13.6" r="1.15" fill="#F0C2A4" stroke="none" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-bang" transform="translate(40 22)">
        <path d="M8 1.4V7.6" />
        <circle cx="8" cy="10.4" r="1.15" fill="#F0C2A4" stroke="none" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-code" transform="translate(39.6 21)">
        <path d="M5.2 1.4 1.4 6.6 5.2 11.8" />
        <path d="M10.8 1.4 14.6 6.6 10.8 11.8" />
        <path d="M9.1 0.6 6.9 12.6" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-waves" transform="translate(57 20)">
        <path className="rs-rubi-wave" d="M0.6 4.4c1.8 1.4 1.8 3.5 0 4.9" />
        <path className="rs-rubi-wave" d="M4.6 2c2.7 2.2 2.7 6 0 8.2" />
        <path className="rs-rubi-wave rs-rubi-wave-3" d="M8.6 0.2c3.4 2.8 3.4 7.6 0 10.4" />
      </g>
      <g className="rs-rubi-glyph rs-rubi-glyph-z" transform="translate(56 21)">
        <path d="M1.2 1.8H9.2L1.2 8.6H9.2" />
      </g>
      <path
        className="rs-rubi-glyph rs-rubi-glyph-spark"
        d="M70 16.2 71.5 20.4 75.8 21.6 71.5 22.9 70 27.2 68.5 22.9 64.2 21.6 68.5 20.4Z"
        fill="#F0C2A4"
        stroke="none"
      />
    </g>
  );
}

export function RubiSprite({ state, className }: RubiSpriteProps) {
  const gradientId = useId().replace(/:/g, "");
  const bodyId = `${gradientId}-body`;
  const eyeId = `${gradientId}-eye`;
  const glowId = `${gradientId}-glow`;

  return (
    <svg
      className={["rs-rubi", className].filter(Boolean).join(" ")}
      data-state={state}
      viewBox="0 0 96 96"
      width="68"
      height="68"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={bodyId} cx="40%" cy="34%" r="72%">
          <stop offset="0%" stopColor="#2E3036" />
          <stop offset="68%" stopColor="#232428" />
          <stop offset="100%" stopColor="#17181B" />
        </radialGradient>
        <radialGradient id={eyeId} cx="38%" cy="34%" r="70%">
          <stop offset="0%" stopColor="#FBE6DC" />
          <stop offset="58%" stopColor="#E7A488" />
          <stop offset="100%" stopColor="#C2694A" />
        </radialGradient>
        <filter id={glowId} x="-70%" y="-70%" width="240%" height="240%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="1.35" />
        </filter>
        <filter id={`${gradientId}-glow-hot`} x="-80%" y="-80%" width="260%" height="260%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
      </defs>

      <ellipse className="rs-rubi-shadow" cx="48" cy="88" rx="18" ry="3.1" />

      <g className="rs-rubi-tilt">
        <g className="rs-rubi-sway">
          <g className="rs-rubi-pirouette">
            <g className="rs-rubi-breathe">
              <circle className="rs-rubi-halo" cx="48" cy="48" r="33.2" filter={`url(#${glowId})`} />
              <circle className="rs-rubi-halo rs-rubi-halo-hot" cx="48" cy="48" r="33.6" filter={`url(#${gradientId}-glow-hot)`} />
              <circle className="rs-rubi-body" cx="48" cy="48" r="32" fill={`url(#${bodyId})`} />
              <ellipse cx="39" cy="33" rx="13" ry="7.5" fill="#FFFFFF" opacity="0.08" />
              <Eye side="l" eyeId={eyeId} />
              <Eye side="r" eyeId={eyeId} />
              <path className="rs-rubi-smile" d="M38.2 70.2Q48 74.6 57.8 70.2" />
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
  attention?: boolean;
  arriving?: boolean;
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
  attention = false,
  arriving = false,
  label,
  expanded = false,
  controls,
  badgeCount = 0,
  onClick,
  onHoverChange,
  onFocusChange
}, ref) {
  const badge = badgeCount > 9 ? "9+" : String(badgeCount);

  return (
    <button
      ref={ref}
      type="button"
      className={[
        "rs-rubi-button",
        attention ? "is-attention" : "",
        arriving ? "is-arriving" : "",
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
      <RubiSprite state={state} />
      {badgeCount > 0 && <span className="rs-rubi-badge">{badge}</span>}
    </button>
  );
});
