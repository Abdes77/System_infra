// A preview in a currency that Stripe counts in other units than `@erp/money` (TUI08S13a). The
// table itself is proven in ../adapters/stripe-decimals.test.ts.
import { describe, expect, it } from 'vitest';
import { StripeCurrencyError } from '../../src/adapters/stripe-decimals.ts';
import { previewChange } from '../../src/billing/index.ts';
import { answers, line, NOW, preview } from './preview-support.ts';

describe('a preview in such a currency', () => {
  const input = {
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    itemId: 'si_1',
    priceId: 'price_new',
    quantity: 1,
    periodEnd: NOW + 1000,
    prorationDate: NOW,
  };

  it('says what is due, the credit and what comes next in the units of @erp/money', async () => {
    const up = answers(
      preview([line(-100_000, NOW, { proration: true }), line(250_050, NOW, { proration: true })], {
        currency: 'huf',
      }),
      preview(
        [
          line(-100_000, NOW, { proration: true }),
          line(250_050, NOW, { proration: true }),
          line(500_000, NOW + 1000),
        ],
        { currency: 'huf' },
      ),
    );
    expect(await previewChange(input, up)).toEqual({
      dueNow: { amount: 1501, currency: 'huf' },
      next: { amount: 5000, currency: 'huf', at: NOW + 1000 },
      prorationDate: NOW,
    });
    const down = answers(
      preview([line(-100_050, NOW, { proration: true }), line(500_000, NOW + 1000)], {
        currency: 'huf',
      }),
    );
    expect(
      await previewChange({ ...input, prorationBehavior: 'create_prorations' }, down),
    ).toMatchObject({
      dueNow: { amount: 0, currency: 'huf' },
      credit: { amount: 1000, currency: 'huf' },
      next: { amount: 4000, currency: 'huf' },
    });
  });

  it('an amount that has not changed never looks changed: it is rounded the same each time', async () => {
    for (const amount of [1, 99, 100, 101, 250_050]) {
      const said = await Promise.all(
        [0, 1].map(async () => {
          const now = preview([line(amount, NOW, { proration: true })], { currency: 'huf' });
          const next = preview([line(500_000, NOW + 1000)], { currency: 'huf' });
          return (await previewChange(input, answers(now, next))).dueNow;
        }),
      );
      expect(said[1]).toEqual(said[0]);
      expect(said[0]?.amount).toBe(Math.ceil(amount / 100));
    }
  });

  it('is refused when nothing says what the amounts mean, and passes in thousandths', async () => {
    const asked = { ...input, prorationBehavior: 'create_prorations' as const };
    const lyd = answers(preview([line(1000, NOW + 1000)], { currency: 'lyd' }));
    await expect(previewChange(asked, lyd)).rejects.toThrow(StripeCurrencyError);
    const kwd = answers(preview([line(5120, NOW + 1000)], { currency: 'kwd' }));
    expect((await previewChange(asked, kwd)).next).toMatchObject({ amount: 5120, currency: 'kwd' });
  });
});
