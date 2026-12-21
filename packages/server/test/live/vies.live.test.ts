// Asks the European Commission's real VIES service about VAT numbers. Run with
// `pnpm test:live vies`; skipped unless ERP_LIVE=1, which `pnpm test:live` sets. An offline machine
// or a VIES / member-state outage skips the case at run time; any other failure means the request or
// answer shape is wrong. VIES_LIVE_REQUESTER (a VAT number with its prefix) adds the request
// identifier check.
import { describe, expect, it } from 'vitest';
import { type ViesAdapter, type ViesAnswer, viesAdapter } from '../../src/adapters/vies.ts';

// A large company's published number (Google Ireland Limited).
const KNOWN = { country: 'IE', number: '6388047V' };
// The right shape for Ireland, not registered.
const MADE_UP = { country: 'IE', number: '1234567X' };

const SKIP_DETAILS = new Set([
  'network',
  'timeout',
  'http_429',
  'MS_UNAVAILABLE',
  'MS_MAX_CONCURRENT_REQ',
  'SERVICE_UNAVAILABLE',
  'TIMEOUT',
  'GLOBAL_MAX_CONCURRENT_REQ',
]);

function isOutage(detail: string | undefined): boolean {
  return detail !== undefined && (SKIP_DETAILS.has(detail) || /^http_5\d\d$/.test(detail));
}

/** Skips the case on an outage; fails on any other unavailable answer. */
function settle(a: ViesAnswer, skip: (note?: string) => never): ViesAnswer {
  if (a.status === 'unavailable') {
    if (isOutage(a.detail)) {
      console.warn(`vies live: skipped, VIES unavailable (${a.detail})`);
      skip(`VIES unavailable: ${a.detail}`);
    }
    throw new Error(`vies live: unexpected unavailable answer: ${a.detail ?? 'no detail'}`);
  }
  return a;
}

describe.skipIf(process.env.ERP_LIVE !== '1')('live VIES', () => {
  const adapter = (): ViesAdapter =>
    viesAdapter({ ...process.env, VIES_SOURCE: 'vies' }) as ViesAdapter;
  const requester = (process.env.VIES_LIVE_REQUESTER ?? '').replace(/\s+/g, '').toUpperCase();

  it('says a registered number is valid', async (ctx) => {
    const a = settle(await adapter().check(KNOWN), ctx.skip);
    expect(a.status).toBe('valid');
    expect(new Date(a.checkedAt).toISOString()).toBe(a.checkedAt);
  }, 30_000);

  it('says a made-up number is invalid', async (ctx) => {
    const a = settle(await adapter().check(MADE_UP), ctx.skip);
    expect(a.status).toBe('invalid');
    expect(new Date(a.checkedAt).toISOString()).toBe(a.checkedAt);
  }, 30_000);

  it.skipIf(requester === '')(
    'gives a request identifier when a requester is named',
    async (ctx) => {
      const a = settle(
        await adapter().check({
          ...KNOWN,
          requester: { country: requester.slice(0, 2), number: requester.slice(2) },
        }),
        ctx.skip,
      );
      expect(a.status).toBe('valid');
      expect((a.requestIdentifier ?? '').length).toBeGreaterThan(0);
    },
    30_000,
  );
});
