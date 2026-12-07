// Error reporting (docs/ARCHITECTURE.md section 4, item 1): active only when SENTRY_DSN is set.
// The error is sent to Sentry as an event envelope over HTTPS with `fetch`: the SDK pulls in
// packages whose licences `pnpm check:licences` does not allow.
import { scrubSecrets } from '../adapters/scrub.ts';

export type ErrorReporter = (error: unknown, info: { requestId: string }) => void | Promise<void>;

interface Dsn {
  /** `https://host/api/<project>/envelope/?sentry_key=<key>&sentry_version=7`. */
  url: string;
}

/** The envelope address of a DSN (`https://<key>@<host>/<project>`), or null when malformed. */
export function envelopeUrl(dsn: string): Dsn | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.split('/').filter(Boolean).at(-1);
    if (!u.username || !project) return null;
    const prefix = u.pathname.split('/').filter(Boolean).slice(0, -1).join('/');
    const path = prefix ? `/${prefix}` : '';
    return {
      url: `${u.protocol}//${u.host}${path}/api/${project}/envelope/?sentry_key=${u.username}&sentry_version=7`,
    };
  } catch {
    return null;
  }
}

/** The envelope text of one error event. */
export function envelopeOf(error: unknown, requestId: string, dsn: string): string {
  const eventId = crypto.randomUUID().replaceAll('-', '');
  const err = error instanceof Error ? error : new Error(String(error));
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    environment: process.env.APP_ENV,
    tags: { requestId },
    exception: { values: [{ type: err.name, value: scrubSecrets(err.message) }] },
    extra: { stack: err.stack === undefined ? undefined : scrubSecrets(err.stack) },
  };
  const header = { event_id: eventId, sent_at: new Date().toISOString(), dsn };
  return [header, { type: 'event' }, event].map((part) => JSON.stringify(part)).join('\n');
}

/** The default reporter: nothing without SENTRY_DSN (read at each call). */
export const reportError: ErrorReporter = async (error, info) => {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  const target = envelopeUrl(dsn);
  if (!target) return;
  await fetch(target.url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-sentry-envelope' },
    body: envelopeOf(error, info.requestId, dsn),
    signal: AbortSignal.timeout(5000),
  });
};
