// Posts one real test event to the owner's Sentry project. Run with `pnpm test:live sentry`;
// skipped unless ERP_LIVE=1 (which `pnpm test:live` sets) and SENTRY_DSN is set.
import { describe, expect, it } from 'vitest';
import { envelopeOf, envelopeUrl } from '../../src/middleware/report.ts';

const dsn = process.env.SENTRY_DSN?.trim() ?? '';

function failingFunction(): Error {
  return new Error('a test event of pnpm test:live sentry');
}

describe.skipIf(process.env.ERP_LIVE !== '1')('live Sentry envelope', () => {
  it.skipIf(!dsn)(
    'Sentry accepts an envelope of an error from a named function',
    async () => {
      const target = envelopeUrl(dsn);
      expect(target).not.toBeNull();
      const res = await fetch((target as { url: string }).url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: envelopeOf(failingFunction(), 'live-test', dsn),
        signal: AbortSignal.timeout(10_000),
      });
      expect(res.status).toBe(200);
    },
    30_000,
  );
});
