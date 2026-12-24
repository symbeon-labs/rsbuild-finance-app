/**
 * Fluxo visual de partículas da Central: Rubi ⇄ módulos.
 *
 * Direção tem significado, nunca é enfeite solto:
 * - outbound (Rubi → módulo): atenção/orientação dela sobre o módulo;
 * - inbound (módulo → Rubi): o módulo reportando estado/pendência.
 *
 * Intensidade vem de estado real: badge de pendência, foco/hover,
 * raciocínio/alerta reais e evento recente. Em repouso o fluxo é
 * presença sutil (ela está ali, observando) — lento e fraco, visualmente
 * distinto de execução. Rajada só com evento real (badge subiu, estado
 * virou pensando/alerta, evento recente registrado).
 */
export type ParticleDirection = "outbound" | "inbound";

export type ParticleLane = {
  /** Quantas partículas visíveis nesta direção (0..MAX). */
  count: number;
  /** Opacidade máxima da partícula no meio do caminho. */
  opacity: number;
  /** Tempo de uma travessia completa, ms. */
  periodMs: number;
  radius: number;
};

export const RUBI_PARTICLE_MAX = 4;

export type ParticleFlowInput = {
  /** Pendências reais do módulo (badge). */
  badge?: number;
  /** Hover/foco neste núcleo. */
  active?: boolean;
  /** Rubi pensando/propondo (estado real). */
  reasoning?: boolean;
  /** Rubi em alerta/aguardando humano (estado real). */
  alert?: boolean;
  /** Idade do último evento real do módulo, ms; null = nenhum conhecido. */
  recentEventAgeMs?: number | null;
  /** Idade da rajada disparada por mudança real observada, ms. */
  burstAgeMs?: number | null;
  reducedMotion?: boolean;
  /** Torre: observação — áreas reportam (inbound) mais do que ela orienta. */
  observation?: boolean;
};

const REST: Record<ParticleDirection, ParticleLane> = {
  outbound: { count: 1, opacity: 0.22, periodMs: 9000, radius: 2 },
  inbound: { count: 1, opacity: 0.18, periodMs: 9800, radius: 2 }
};

function stronger(a: ParticleLane, b: ParticleLane): ParticleLane {
  return {
    count: Math.max(a.count, b.count),
    opacity: Math.max(a.opacity, b.opacity),
    periodMs: Math.min(a.periodMs, b.periodMs),
    radius: Math.max(a.radius, b.radius)
  };
}

export function particleFlow(input: ParticleFlowInput): Record<ParticleDirection, ParticleLane> {
  let outbound = { ...REST.outbound };
  let inbound = { ...REST.inbound };
  if (input.observation) {
    // Varredura da Torre: fluxo de reporte contínuo e contido das áreas
    // para ela; orientação dela só acompanha, sem virar comando.
    inbound = { count: 2, opacity: 0.34, periodMs: 6400, radius: 2.2 };
    outbound = { count: 1, opacity: 0.14, periodMs: 12000, radius: 1.8 };
  }

  const badge = Math.max(0, input.badge ?? 0);
  if (badge > 0) {
    // Módulo com pendência reporta para a Rubi: inbound cresce com a
    // pendência (log, teto no máximo), outbound só acompanha.
    const scale = Math.min(3, Math.ceil(Math.log10(badge + 1) * 2));
    inbound = stronger(inbound, { count: 1 + scale, opacity: 0.55, periodMs: 4200, radius: 2.4 });
    outbound = stronger(outbound, { count: 2, opacity: 0.4, periodMs: 5200, radius: 2.2 });
  }
  if (input.reasoning) {
    outbound = stronger(outbound, { count: 4, opacity: 0.85, periodMs: 1900, radius: 2.8 });
    inbound = stronger(inbound, { count: 2, opacity: 0.5, periodMs: 2600, radius: 2.4 });
  }
  if (input.alert) {
    inbound = stronger(inbound, { count: 4, opacity: 0.8, periodMs: 2400, radius: 2.6 });
  }
  const recent = input.recentEventAgeMs;
  if (recent != null && recent >= 0 && recent < 60_000) {
    const fade = 1 - recent / 60_000;
    inbound = stronger(inbound, { count: 3, opacity: 0.35 + 0.45 * fade, periodMs: 3000, radius: 2.5 });
  }
  const burst = input.burstAgeMs;
  if (burst != null && burst >= 0 && burst < 2600) {
    const fade = 1 - burst / 2600;
    const lane: ParticleLane = { count: RUBI_PARTICLE_MAX, opacity: 0.55 + 0.45 * fade, periodMs: 1300, radius: 3 };
    outbound = stronger(outbound, lane);
    inbound = stronger(inbound, lane);
  }
  if (input.active) {
    const lane: ParticleLane = { count: 4, opacity: 0.95, periodMs: 2400, radius: 3.2 };
    outbound = stronger(outbound, lane);
    inbound = stronger(inbound, lane);
  }
  if (input.reducedMotion) {
    // Reduz, nunca mata: menos partículas, mais lentas e mais fracas —
    // o fluxo continua legível para quem desligou animação no sistema.
    const calm = (lane: ParticleLane): ParticleLane => ({
      count: Math.min(lane.count, 2),
      opacity: lane.opacity * 0.75,
      periodMs: lane.periodMs * 2.5,
      radius: lane.radius
    });
    outbound = calm(outbound);
    inbound = calm(inbound);
  }
  return { outbound, inbound };
}

/**
 * Ponto de uma partícula na conexão centro⇄nó. t 0..1 é o progresso da
 * travessia na direção dela; cada direção corre numa pista levemente
 * deslocada da linha, para os dois sentidos não se sobreporem.
 */
export function particlePoint(
  node: { x: number; y: number },
  t: number,
  direction: ParticleDirection
) {
  const clamped = Math.max(0, Math.min(1, t));
  const along = direction === "outbound" ? clamped : 1 - clamped;
  const length = Math.hypot(node.x, node.y) || 1;
  const lane = direction === "outbound" ? 3.5 : -3.5;
  const px = (-node.y / length) * lane;
  const py = (node.x / length) * lane;
  // Pista só no meio do caminho: nasce e morre sobre a linha.
  const envelope = clamped === 0 || clamped === 1 ? 0 : Math.sin(clamped * Math.PI);
  return {
    x: node.x * along + px * envelope,
    y: node.y * along + py * envelope
  };
}
