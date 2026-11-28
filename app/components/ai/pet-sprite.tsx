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

const STATE_DURATIONS: Record<PetAnimationState, number> = {
  idle: 2.4,
  happy: 1.6,
  confident: 1.8,
  thinking: 1.6,
  analyzing: 1.6,
  writing: 1.6,
  surprised: 1.4,
  attention: 1.8,
  uncertain: 1.8,
  understanding: 1.8,
  executing: 1.6,
  warning: 1.6,
  error: 1.6,
  offline: 3,
  sleeping: 3,
  listening: 1.6,
  speaking: 1.4,
  processing: 1.2
};

const FRAME_COUNT = 6;
const FRAME_PX = 96;

interface PetSpriteProps {
  state: PetAnimationState;
  size?: number;
}

export function PetSprite({ state, size = 64 }: PetSpriteProps) {
  const duration = STATE_DURATIONS[state];
  const keyframeName = `pet-sprite-${state}`;
  const scale = size / FRAME_PX;

  return (
    <div
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        overflow: "hidden",
        position: "relative"
      }}
    >
      <style>{`
        @keyframes ${keyframeName} {
          from { background-position: 0px 0px; }
          to { background-position: -${FRAME_PX * FRAME_COUNT}px 0px; }
        }
      `}</style>
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: FRAME_PX,
          height: FRAME_PX,
          backgroundImage: `url(/pet/${state}_spritesheet.png)`,
          backgroundRepeat: "no-repeat",
          backgroundSize: `${FRAME_PX * FRAME_COUNT}px ${FRAME_PX}px`,
          animation: `${keyframeName} ${duration}s steps(${FRAME_COUNT}) infinite`,
          transform: `scale(${scale})`,
          transformOrigin: "top left"
        }}
      />
    </div>
  );
}
