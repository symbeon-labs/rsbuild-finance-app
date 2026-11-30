"use client";

import { forwardRef, useId } from "react";
import type { AssistantState } from "@/lib/assistant-motion";

interface RubiSpriteProps {
  state: AssistantState;
  className?: string;
}

function OpenEye({ cx, cy, side, eyeId }: { cx: number; cy: number; side: "l" | "r"; eyeId: string }) {
  return (
    <g className={`rs-rubi-eye-slot rs-rubi-eye-${side}`} transform={`translate(${cx} ${cy})`}>
      <g className="rs-rubi-eye-scale">
        <g className="rs-rubi-eye-blink">
          <g className="rs-rubi-eyes-open">
            <ellipse rx="5.5" ry="7.8" fill={`url(#${eyeId})`} />
            <g className="rs-rubi-pupil">
              <ellipse cx="0.35" cy="1.15" rx="1.15" ry="1.85" fill="#2B2C2E" opacity="0.42" />
              <circle cx="-1.25" cy="-2.45" r="1.45" fill="#F8E6DE" />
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
  const eyeId = `${gradientId}-eye`;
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
        <radialGradient id={bodyId} cx="40%" cy="34%" r="72%">
          <stop offset="0%" stopColor="#2E3036" />
          <stop offset="68%" stopColor="#232428" />
          <stop offset="100%" stopColor="#17181B" />
        </radialGradient>
        <radialGradient id={eyeId} cx="36%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#F3C7B6" />
          <stop offset="46%" stopColor="#C2694A" />
          <stop offset="100%" stopColor="#B5583C" />
        </radialGradient>
        <radialGradient id={blushId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C6B8B0" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#C6B8B0" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse className="rs-rubi-shadow" cx="48" cy="89" rx="16" ry="3.1" />

      <g className="rs-rubi-tilt">
        <g className="rs-rubi-sway">
          <g className="rs-rubi-breathe">
            <path
              className="rs-rubi-body"
              d="M48 15C65 14.2 80 28 81 46.5C82 65.5 68 84 48 84.5C27.5 85 14.5 66.5 15.5 47C16.5 27.5 31.5 15.8 48 15Z"
              fill={`url(#${bodyId})`}
            />
            <ellipse cx="37" cy="30" rx="12" ry="7" fill="#FFFFFF" opacity="0.12" />
            <ellipse className="rs-rubi-cheek" cx="27.5" cy="56" rx="5.2" ry="3.1" fill={`url(#${blushId})`} />
            <ellipse className="rs-rubi-cheek" cx="68.5" cy="56" rx="5.2" ry="3.1" fill={`url(#${blushId})`} />

            <path className="rs-rubi-brow rs-rubi-brow-l" d="M30 34.5Q36.2 31.2 42.2 34.2" fill="none" stroke="#E6D7C3" strokeWidth="2" strokeLinecap="round" />
            <path className="rs-rubi-brow rs-rubi-brow-r" d="M53.8 34.2Q59.8 31.2 66 34.5" fill="none" stroke="#E6D7C3" strokeWidth="2" strokeLinecap="round" />

            <OpenEye cx={37.2} cy={45.5} side="l" eyeId={eyeId} />
            <OpenEye cx={58.8} cy={45.5} side="r" eyeId={eyeId} />

            <g className="rs-rubi-eyes-soft" fill="none" stroke="#C2694A" strokeWidth="2.2" strokeLinecap="round">
              <path d="M31.4 46.2Q37.2 40.4 43 46.2" />
              <path d="M53 46.2Q58.8 40.4 64.6 46.2" />
            </g>
            <g className="rs-rubi-eyes-shut" fill="none" stroke="#C2694A" strokeWidth="2.2" strokeLinecap="round">
              <path d="M32 47.2H42.4" />
              <path d="M53.6 47.2H64" />
            </g>
            <path className="rs-rubi-wink" d="M53 46.6Q58.8 42.2 64.6 46.6" fill="none" stroke="#C2694A" strokeWidth="2.2" strokeLinecap="round" />

            <g fill="none" stroke="#C6B8B0" strokeWidth="2.4" strokeLinecap="round">
              <path className="rs-rubi-mouth rs-rubi-mouth-soft" d="M39 63Q48 69.5 57 63" />
              <path className="rs-rubi-mouth rs-rubi-mouth-smile" d="M37.5 61.5Q48 71 58.5 61.5" />
              <path className="rs-rubi-mouth rs-rubi-mouth-unsure" d="M39 63.5Q43 60.8 48 63.2T57 63.5" />
              <path className="rs-rubi-mouth rs-rubi-mouth-flat" d="M41 63.5H55" />
              <path className="rs-rubi-mouth rs-rubi-mouth-frown" d="M40 66.5Q48 61.2 56 66.5" />
            </g>
            <path className="rs-rubi-mouth rs-rubi-mouth-grin" d="M37.5 60.5Q48 73 58.5 60.5Q48 66 37.5 60.5Z" fill="#C6B8B0" />
            <g className="rs-rubi-mouth rs-rubi-mouth-open">
              <ellipse cx="48" cy="64" rx="5" ry="4.2" fill="#121316" />
              <ellipse cx="46.6" cy="62.6" rx="1.5" ry="1" fill="#C6B8B0" opacity="0.55" />
            </g>
            <g className="rs-rubi-mouth rs-rubi-mouth-o">
              <ellipse cx="48" cy="64" rx="4.3" ry="4.8" fill="#121316" />
              <ellipse cx="46.8" cy="62.8" rx="1.3" ry="1" fill="#E6D7C3" opacity="0.5" />
            </g>

            <circle className="rs-rubi-alert" cx="48" cy="49" r="38" fill="none" stroke="#B5583C" strokeWidth="1.6" />

            <g className="rs-rubi-overlay rs-rubi-dots" fill="#C2694A">
              <circle className="rs-rubi-dot" cx="40" cy="12.5" r="2" />
              <circle className="rs-rubi-dot" cx="48" cy="10.5" r="2" />
              <circle className="rs-rubi-dot" cx="56" cy="12.5" r="2" />
            </g>
            <path
              className="rs-rubi-overlay rs-rubi-spark"
              d="M76 18.5L77.3 22.1L81.1 22.4L78.2 24.7L79.2 28.4L76 26.3L72.8 28.4L73.8 24.7L70.9 22.4L74.7 22.1Z"
              fill="#B5583C"
            />
            <g className="rs-rubi-overlay rs-rubi-zzz" fill="none" stroke="#C2694A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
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
        arriving ? "is-arriving" : ""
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
