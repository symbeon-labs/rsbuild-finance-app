"use client";

import { forwardRef, useId } from "react";
import type { AssistantState } from "@/lib/assistant-motion";

interface RubiSpriteProps {
  state: AssistantState;
  className?: string;
}

function OpenEye({ cx, cy, side }: { cx: number; cy: number; side: "l" | "r" }) {
  return (
    <g className={`rs-rubi-eye-slot rs-rubi-eye-${side}`} transform={`translate(${cx} ${cy})`}>
      <g className="rs-rubi-eye-scale">
        <g className="rs-rubi-eye-blink">
          <g className="rs-rubi-eyes-open">
            <ellipse rx="6.3" ry="7.1" fill="#FBF8F4" stroke="#614943" strokeWidth="1.6" />
            <g className="rs-rubi-pupil">
              <ellipse rx="2.7" ry="3.05" fill="#614943" />
              <ellipse cx="-0.35" cy="0.55" rx="1.35" ry="1.5" fill="#2B2C2E" />
              <circle cx="-1.7" cy="-2.15" r="1.2" fill="#F7F1E7" />
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

export function RubiSprite({ state, className }: RubiSpriteProps) {
  const gradientId = useId().replace(/:/g, "");
  const bodyId = `${gradientId}-body`;
  const blushId = `${gradientId}-blush`;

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
        <linearGradient id={bodyId} x1="32%" y1="0%" x2="68%" y2="100%">
          <stop offset="0%" stopColor="#F7F1E7" />
          <stop offset="58%" stopColor="#E6D7C2" />
          <stop offset="100%" stopColor="#D2C2A8" />
        </linearGradient>
        <radialGradient id={blushId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#B5583C" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#B5583C" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse className="rs-rubi-shadow" cx="48" cy="89" rx="16" ry="3.1" />

      <g className="rs-rubi-tilt">
        <g className="rs-rubi-sway">
          <g className="rs-rubi-breathe">
            <path
              d="M48 15C65 14.2 80 28 81 46.5C82 65.5 68 84 48 84.5C27.5 85 14.5 66.5 15.5 47C16.5 27.5 31.5 15.8 48 15Z"
              fill={`url(#${bodyId})`}
              stroke="#614943"
              strokeWidth="1.8"
            />
            <ellipse cx="37" cy="30" rx="12" ry="7" fill="#FFFFFF" opacity="0.38" />
            <ellipse className="rs-rubi-cheek" cx="27.5" cy="56" rx="5.2" ry="3.1" fill={`url(#${blushId})`} />
            <ellipse className="rs-rubi-cheek" cx="68.5" cy="56" rx="5.2" ry="3.1" fill={`url(#${blushId})`} />

            <path className="rs-rubi-brow rs-rubi-brow-l" d="M30 34.5Q36.2 31.2 42.2 34.2" fill="none" stroke="#614943" strokeWidth="2" strokeLinecap="round" />
            <path className="rs-rubi-brow rs-rubi-brow-r" d="M53.8 34.2Q59.8 31.2 66 34.5" fill="none" stroke="#614943" strokeWidth="2" strokeLinecap="round" />

            <OpenEye cx={36.5} cy={46} side="l" />
            <OpenEye cx={59.5} cy={46} side="r" />

            <g className="rs-rubi-eyes-soft" fill="none" stroke="#614943" strokeWidth="2.2" strokeLinecap="round">
              <path d="M30.2 46.5Q36.5 40.6 42.8 46.5" />
              <path d="M53.2 46.5Q59.5 40.6 65.8 46.5" />
            </g>
            <g className="rs-rubi-eyes-shut" fill="none" stroke="#614943" strokeWidth="2.2" strokeLinecap="round">
              <path d="M31 47.5H42" />
              <path d="M54 47.5H65" />
            </g>
            <path className="rs-rubi-wink" d="M53.2 47Q59.5 42.4 65.8 47" fill="none" stroke="#614943" strokeWidth="2.2" strokeLinecap="round" />

            <g fill="none" stroke="#614943" strokeWidth="2.4" strokeLinecap="round">
              <path className="rs-rubi-mouth rs-rubi-mouth-soft" d="M39 63Q48 69.5 57 63" />
              <path className="rs-rubi-mouth rs-rubi-mouth-smile" d="M37.5 61.5Q48 71 58.5 61.5" />
              <path className="rs-rubi-mouth rs-rubi-mouth-unsure" d="M39 63.5Q43 60.8 48 63.2T57 63.5" />
              <path className="rs-rubi-mouth rs-rubi-mouth-flat" d="M41 63.5H55" />
              <path className="rs-rubi-mouth rs-rubi-mouth-frown" d="M40 66.5Q48 61.2 56 66.5" />
            </g>
            <path className="rs-rubi-mouth rs-rubi-mouth-grin" d="M37.5 60.5Q48 73 58.5 60.5Q48 66 37.5 60.5Z" fill="#614943" />
            <g className="rs-rubi-mouth rs-rubi-mouth-open">
              <ellipse cx="48" cy="64" rx="5" ry="4.2" fill="#614943" />
              <ellipse cx="48" cy="65.2" rx="3.1" ry="1.5" fill="#C2694A" />
            </g>
            <g className="rs-rubi-mouth rs-rubi-mouth-o">
              <ellipse cx="48" cy="64" rx="4.3" ry="4.8" fill="#614943" />
              <ellipse cx="46.8" cy="62.8" rx="1.3" ry="1" fill="#F7F1E7" opacity="0.45" />
            </g>

            <circle className="rs-rubi-alert" cx="48" cy="49" r="38" fill="none" stroke="#B5583C" strokeWidth="1.6" />

            <g className="rs-rubi-overlay rs-rubi-dots" fill="#614943">
              <circle className="rs-rubi-dot" cx="40" cy="12.5" r="2" />
              <circle className="rs-rubi-dot" cx="48" cy="10.5" r="2" />
              <circle className="rs-rubi-dot" cx="56" cy="12.5" r="2" />
            </g>
            <path
              className="rs-rubi-overlay rs-rubi-spark"
              d="M76 18.5L77.3 22.1L81.1 22.4L78.2 24.7L79.2 28.4L76 26.3L72.8 28.4L73.8 24.7L70.9 22.4L74.7 22.1Z"
              fill="#B5583C"
            />
            <g className="rs-rubi-overlay rs-rubi-zzz" fill="none" stroke="#614943" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M64 16H70L64 21H70" />
              <path d="M70 12H74.5L70 16H74.5" />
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
        arriving ? "is-arriving" : ""
      ].filter(Boolean).join(" ")}
      aria-label={label}
      aria-expanded={expanded}
      aria-haspopup="true"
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
