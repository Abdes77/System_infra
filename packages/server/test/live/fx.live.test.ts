// Downloads the European Central Bank's real reference-rate files and checks that they still
// parse. Run with `FX_SOURCE=ecb pnpm test:live fx` (the test always reads the ECB, whatever
// FX_SOURCE says); skipped unless ERP_LIVE=1, which `pnpm test:live` sets.
import { describe, expect, it } from 'vitest';
import { type FxDay, fxAdapter } from '../../src/adapters/fx.ts';

const RATE = /^[0-9]{1,12}(\.[0-9]{1,12})?$/;

function expectShape(days: FxDay[]): void {
  expect(days.length).toBeGreaterThanOrEqual(1);
  for (const d of days) {
    expect(d.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.rates.length).toBeGreaterThanOrEqual(20);
    const usd = d.rates.find((r) => r.currency === 'USD');
    expect(usd, `USD on ${d.day}`).toBeDefined();
    expect(usd?.rate).toMatch(RATE);
  }
}

describe.skipIf(process.env.ERP_LIVE !== '1')('live ECB reference rates', () => {
  const adapter = fxAdapter({ ...process.env, FX_SOURCE: 'ecb' });

  it('reads the latest day', async () => {
    expectShape(await (adapter as NonNullable<typeof adapter>).latest());
  }, 60_000);

  it('reads the recent days', async () => {
    expectShape(await (adapter as NonNullable<typeof adapter>).recent());
  }, 60_000);
});
