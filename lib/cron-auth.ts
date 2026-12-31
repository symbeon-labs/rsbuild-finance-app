import { timingSafeEqual } from "node:crypto";

/**
 * Motivo nomeado da recusa do cron. O despertar programado falhou por
 * dias sem deixar rastro: a rota respondia 401 silencioso e nenhum
 * evento de auditoria nasce de chamada não autorizada. O motivo vai
 * para o log do servidor (nunca o valor do segredo nem do header),
 * para a próxima execução dizer se o CRON_SECRET falta no ambiente,
 * se divergiu, ou se a chamada nem trouxe autorização.
 */
export type CronAuthFailure =
  | "cron_secret_missing"
  | "authorization_missing"
  | "cron_secret_mismatch";

export function cronAuthFailure(
  authorization: string | null,
  secret: string | undefined
): CronAuthFailure | null {
  if (!secret) return "cron_secret_missing";
  if (!authorization) return "authorization_missing";
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(authorization);
  if (expected.length !== received.length) return "cron_secret_mismatch";
  return timingSafeEqual(expected, received) ? null : "cron_secret_mismatch";
}

/** Fail-closed: sem segredo configurado ou divergente, cron não roda. */
export function isCronAuthorized(authorization: string | null, secret: string | undefined): boolean {
  return cronAuthFailure(authorization, secret) === null;
}

/**
 * Registra a recusa no log do servidor com rota e motivo, sem segredo.
 * `vercelCronSchedule` é a expressão que disparou (header público do
 * agendador): presente, prova que o agendador chamou e a recusa foi
 * nossa; ausente, a chamada não veio do agendamento.
 */
export function logCronAuthFailure(input: {
  route: string;
  reason: CronAuthFailure;
  vercelCronSchedule: string | null;
}): void {
  console.error(JSON.stringify({
    event: "cron_auth_rejected",
    route: input.route,
    reason: input.reason,
    scheduler: input.vercelCronSchedule ? "vercel-cron" : "unknown",
    schedule: input.vercelCronSchedule
  }));
}

/**
 * Guarda única das rotas de cron: devolve o motivo da recusa (já
 * registrado em log) ou null quando autorizado. A resposta HTTP segue
 * genérica — o motivo é diagnóstico interno, não oráculo externo.
 */
export function guardCronRequest(request: Request, route: string): CronAuthFailure | null {
  const reason = cronAuthFailure(
    request.headers.get("authorization"),
    process.env.CRON_SECRET
  );
  if (reason) {
    logCronAuthFailure({
      route,
      reason,
      vercelCronSchedule: request.headers.get("x-vercel-cron-schedule")
    });
  }
  return reason;
}
