// Talks to Stripe Tax in test mode through the platform's tax-provider adapter. Run with
// `TAX_PROVIDER=stripe pnpm test:live tax-provider`; skipped unless ERP_LIVE is 1 and both
// STRIPE_TAX_API_KEY and STRIPE_TAX_LIVE_ACCOUNT (a test-mode connected account, acct_...) are set,
// and refused with a key that is not a test-mode key (`sk_test_` or `rk_test_`). It calculates one
// line for a California address, records the transaction under a reference unique to the run,
// records it again (the same id comes back), and reverses it fully. `.env.test` points the gate at
// the fake (FAKE_EGRESS_DIR); this check puts the real gate in place for its run.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { egressFromEnv } from '@erp/egress';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { taxProviderAdapter } from '../../src/adapters/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const key = (process.env.STRIPE_TAX_API_KEY ?? '').trim();
const account = (process.env.STRIPE_TAX_LIVE_ACCOUNT ?? '').trim();
const ready = process.env.ERP_LIVE === '1' && key !== '' && account !== '';

describe.skipIf(!ready)('live Stripe Tax (test mode)', () => {
  beforeAll(() => {
    if (!key.startsWith('sk_test_') && !key.startsWith('rk_test_')) {
      throw new Error(
        'tax-provider.live: refusing to run with a key that is not a test key (sk_test_ or rk_test_)',
      );
    }
    setEgressForTests(egressFromEnv(process.env));
  });
  afterAll(() => {
    setEgressForTests(null);
  });

  it('calculates, records (twice, one transaction) and reverses one California line', async () => {
    const provider = taxProviderAdapter();
    expect(provider.provider).toBe('stripe_tax');
    const run = newId();

    const calc = await provider.calculate(account, {
      currency: 'USD',
      taxDate: new Date().toISOString().slice(0, 10),
      customer: {
        line1: '354 Oyster Point Blvd',
        city: 'South San Francisco',
        region: 'CA',
        postalCode: '94080',
        country: 'US',
        exempt: false,
      },
      lines: [
        { reference: `live-${run}:1`, amount: 10000, quantity: '1', taxCode: 'txcd_99999999' },
      ],
    });
    expect(calc.ok).toBe(true);
    if (!calc.ok) return;
    expect(calc.lines).toHaveLength(1);
    expect(calc.lines[0]?.breakdown.some((b) => b.level === 'state' && b.region === 'CA')).toBe(
      true,
    );

    const reference = `live-${run}`;
    const recorded = await provider.recordTransaction(account, {
      calculationId: calc.calculationId,
      reference,
    });
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    const again = await provider.recordTransaction(account, {
      calculationId: calc.calculationId,
      reference,
    });
    expect(again).toEqual({ ok: true, transactionId: recorded.transactionId });

    const reversed = await provider.reverseTransaction(account, {
      transactionId: recorded.transactionId,
      reference: `live-${run}-cn`,
    });
    expect(reversed.ok).toBe(true);
  }, 60_000);
});
