// The secret of the scheduled call (`CRON_SECRET`), shared by `routes/cron.ts` and the readiness
// route of `routes/health.ts`. Its own file so that the health route, which the portal API mounts
// too, never loads the cron route's jobs (and through them the sign-in library; part 20, 4.2).
import { timingSafeEqual } from 'node:crypto';

/** The secret from `x-cron-secret`, or from the host's own `Authorization: Bearer <secret>`. */
export function givenSecret(header: (name: string) => string | undefined): string | undefined {
  const direct = header('x-cron-secret');
  if (direct !== undefined) return direct;
  const bearer = /^Bearer (.+)$/.exec(header('authorization') ?? '');
  return bearer?.[1];
}

/**
 * True when `given` equals CRON_SECRET (constant-time compare). An unset or empty CRON_SECRET
 * refuses everyone.
 */
export function secretMatches(given: string | undefined): boolean {
  const secret = process.env.CRON_SECRET ?? '';
  if (secret === '' || given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
