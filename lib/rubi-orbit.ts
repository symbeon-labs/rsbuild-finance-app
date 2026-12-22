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
