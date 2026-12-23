import { timingSafeEqual } from "node:crypto";

/** Fail-closed: sem segredo configurado ou divergente, cron não roda. */
export function isCronAuthorized(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(authorization);
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}
