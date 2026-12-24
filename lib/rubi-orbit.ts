/** Geometria da órbita neural da Rubi: nós em elipse ao redor do centro. */
export function orbitPoint(index: number, count: number, angleDeg: number, radiusX: number, radiusY: number) {
  const start = -90;
  const theta = ((start + (360 / Math.max(count, 1)) * index + angleDeg) * Math.PI) / 180;
  return { x: Math.cos(theta) * radiusX, y: Math.sin(theta) * radiusY };
}

/**
 * Profundidade orbital: o plano é inclinado para trás, então o arco de
 * cima (y negativo) está longe — núcleo menor, mais opaco e atrás da
 * Rubi; o arco de baixo está perto — maior, sólido e na frente.
 */
export function orbitDepth(point: { y: number }, radiusY: number) {
  const t = radiusY > 0 ? Math.max(-1, Math.min(1, point.y / radiusY)) : 0;
  return {
    // Profundidade legível em qualquer posição da volta: atrás encolhe e
    // apaga de verdade, frente cresce sólido e passa na frente do aro.
    scale: Number((0.99 + t * 0.15).toFixed(3)),
    opacity: Number((0.89 + t * 0.11).toFixed(3)),
    zIndex: t < -0.2 ? 1 : t > 0.2 ? 4 : 2,
    behind: t < -0.2
  };
}

/** Ponto de um pulso viajando do centro até o nó (t de 0 a 1). */
export function pulsePoint(node: { x: number; y: number }, t: number) {
  const clamped = Math.max(0, Math.min(1, t));
  return { x: node.x * clamped || 0, y: node.y * clamped || 0 };
}

/**
 * Régua única do palco da Central. O raio nunca é fixo contra uma altura
 * que mudou: ele é derivado do palco real com folga para o núcleo inteiro
 * (círculo + rótulo + zoom do hover + badge + foco), então nenhum núcleo
 * corta em cima, embaixo ou nas laterais em nenhum ângulo da órbita.
 */
export const RUBI_ORBIT = {
  stageHeight: 510,
  centerRatio: 0.5,
  radiusX: 330,
  radiusY: 168,
  clearanceX: 64,
  clearanceY: 74
} as const;

export type RubiStageVariant = "central" | "torre";

/**
 * Presença por palco, mesma Rubi: na Central ela comanda (órbita viva,
 * sentido horário); na Torre ela observa as áreas — órbita mais lenta,
 * sentido contrário e elipse mais achatada, como varredura de
 * instrumento. Ritmo distinto, identidade idêntica.
 */
export const RUBI_STAGE_PROFILES: Record<RubiStageVariant, { cruise: number; hover: number; radiusX: number; radiusY: number }> = {
  central: { cruise: 12, hover: 5, radiusX: RUBI_ORBIT.radiusX, radiusY: RUBI_ORBIT.radiusY },
  torre: { cruise: -4.5, hover: -1.8, radiusX: 348, radiusY: 126 }
};

export function fitOrbitRadius(stageWidth: number, stageHeight: number, variant: RubiStageVariant = "central") {
  const profile = RUBI_STAGE_PROFILES[variant];
  const cx = stageWidth / 2;
  const cy = stageHeight * RUBI_ORBIT.centerRatio;
  return {
    cx,
    cy,
    rx: Math.max(0, Math.min(profile.radiusX, cx - RUBI_ORBIT.clearanceX)),
    ry: Math.max(
      0,
      Math.min(profile.radiusY, cy - RUBI_ORBIT.clearanceY, stageHeight - cy - RUBI_ORBIT.clearanceY)
    )
  };
}

/**
 * Velocidade da órbita viva (graus/s): cruzeiro legível de verdade
 * (~30s por volta), hover no palco desacelera sem congelar a cena e
 * núcleo ativo/foco pausa — o alvo nunca foge do cursor nem do teclado.
 */
export const RUBI_ORBIT_SPEED = { cruise: 12, hover: 5, active: 0 } as const;

export function orbitSpeedTarget(input: { hasActiveNode: boolean; stageHovered: boolean; reducedMotion?: boolean; variant?: RubiStageVariant }) {
  if (input.hasActiveNode) return RUBI_ORBIT_SPEED.active;
  const profile = RUBI_STAGE_PROFILES[input.variant ?? "central"];
  const base = input.stageHovered ? profile.hover : profile.cruise;
  // Reduced-motion (ex.: efeitos de animação desligados no Windows) reduz
  // a velocidade, nunca congela a cena: Rubi parada lê como quebrada.
  return input.reducedMotion ? base * 0.3 : base;
}
