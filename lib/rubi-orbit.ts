/** Geometria da órbita neural da Rubi: nós em elipse ao redor do centro. */
export function orbitPoint(index: number, count: number, angleDeg: number, radiusX: number, radiusY: number) {
  const start = -90;
  const theta = ((start + (360 / Math.max(count, 1)) * index + angleDeg) * Math.PI) / 180;
  return { x: Math.cos(theta) * radiusX, y: Math.sin(theta) * radiusY };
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
  stageHeight: 462,
  centerRatio: 0.5,
  radiusX: 292,
  radiusY: 168,
  clearanceX: 64,
  clearanceY: 62
} as const;

export function fitOrbitRadius(stageWidth: number, stageHeight: number) {
  const cx = stageWidth / 2;
  const cy = stageHeight * RUBI_ORBIT.centerRatio;
  return {
    cx,
    cy,
    rx: Math.max(0, Math.min(RUBI_ORBIT.radiusX, cx - RUBI_ORBIT.clearanceX)),
    ry: Math.max(
      0,
      Math.min(RUBI_ORBIT.radiusY, cy - RUBI_ORBIT.clearanceY, stageHeight - cy - RUBI_ORBIT.clearanceY)
    )
  };
}
