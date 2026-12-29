// From revenue rows to the value of a unit: the 14 window stories worked out by hand, the 2,000
// histories of tools/kpi/revenue-histories.ts (rows and values must equal those of its own
// arithmetic), and the reference rate of a day that the values are turned with.
import type { RevenueEntry, RevenueRowInput } from '@erp/db';
import type { Rate } from '@erp/money';
import type Stripe from 'stripe';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  expectedOf,
  type History,
  historyOf,
  RATES,
} from '../../../../tools/kpi/revenue-histories.ts';
import { invoiceRows, returnRows } from '../../src/billing/revenue-amounts.ts';
import { countedMinor, entriesOfUnit, stripeDigits } from '../../src/billing/revenue-window.ts';
import { referenceRateOn } from '../../src/money/rates.ts';
import { type FakePlatform, fakePlatform } from '../money/fakes.ts';
import { WINDOW_STORIES } from './revenue-stories/windows.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

function platformOf(rates: Readonly<Record<string, Readonly<Record<string, string>>>>) {
  const fake = fakePlatform();
  for (const [day, of] of Object.entries(rates)) {
    fake.seed(
      day,
      Object.entries(of).map(([currency, rate]) => ({ currency, rate })),
    );
  }
  return fake;
}

/** `countedMinor` with the rates the product itself reads for these entries. */
async function countedByProduct(
  fake: FakePlatform,
  entries: readonly RevenueEntry[],
  window: { seenAt: string; afterHours: number; currency: string },
): Promise<number | null> {
  const rates = new Map<string, Rate | null>();
  for (const entry of entries) {
    const day = entry.paidAt.slice(0, 10);
    const name = `${entry.currency} ${day}`;
    if (!rates.has(name)) {
      rates.set(name, await referenceRateOn(fake.api, entry.currency, window.currency, day));
    }
  }
  return countedMinor(entries, window, (from, day) => rates.get(`${from} ${day}`) ?? null);
}

describe('the values of the window stories', () => {
  it.each(WINDOW_STORIES)('$id: $title', async (story) => {
    const entries = entriesOfUnit(story.rows, story.unit);
    const window = { ...story.unit, afterHours: story.afterHours, currency: story.currency };
    expect(await countedByProduct(platformOf(story.rates), entries, window)).toBe(story.value);
  });
});

const idOf = (named: string | { id: string } | null | undefined): string | null =>
  typeof named === 'string' ? named : (named?.id ?? null);

/** Every row the product makes of what Stripe holds, for the companies of the history (M1, M7). */
function rowsOfHistory({ stripe, companies }: History): RevenueRowInput[] {
  const known = new Set(companies.map((c) => c.subscription));
  return stripe.invoices.flatMap((invoice) => {
    const lines = stripe.lines[invoice.id] ?? [];
    const payments = stripe.invoicePayments.filter((p) => idOf(p.invoice) === invoice.id);
    const ofInvoice = (back: Stripe.Refund | Stripe.Dispute) =>
      payments.some(({ payment }) =>
        payment.type === 'charge'
          ? idOf(payment.charge) === idOf(back.charge)
          : idOf(payment.payment_intent) === idOf(back.payment_intent),
      );
    const rows = invoiceRows(invoice, lines);
    for (const refund of stripe.refunds.filter(ofInvoice)) {
      if (refund.status !== 'succeeded' && refund.status !== 'failed') continue;
      rows.push(...returnRows('refund', refund.id, refund.amount, invoice, lines));
      if (refund.status === 'failed') {
        rows.push(...returnRows('refund_failed', refund.id, refund.amount, invoice, lines));
      }
    }
    for (const dispute of stripe.disputes.filter(ofInvoice)) {
      const moved = dispute.balance_transactions.map((t) => t.amount);
      if (!moved.some((amount) => amount < 0)) continue;
      rows.push(...returnRows('dispute', dispute.id, dispute.amount, invoice, lines));
      if (moved.some((amount) => amount > 0)) {
        rows.push(...returnRows('dispute_won', dispute.id, dispute.amount, invoice, lines));
      }
    }
    return rows.filter((row) => known.has(row.subscription));
  });
}

/** The rows as they are stored when all is over (M14, M15). */
function storedOf(history: History, rows: readonly RevenueRowInput[]): RevenueEntry[] {
  const deleted = new Set(history.deliveries.flatMap((d) => ('delete' in d ? [d.delete] : [])));
  const bySubscription = new Map(history.companies.map((c) => [c.subscription, c]));
  return rows.map((row) => {
    const company = bySubscription.get(row.subscription);
    return {
      source: row.source,
      tenantId: !company || deleted.has(company.key) ? null : company.key,
      userId: company?.person ?? null,
      signedUpAt: company?.signedUpAt ?? null,
      amountMinor: row.amountMinor,
      currency: row.currency,
      paidAt: row.paidAt,
      periodFrom: row.periodFrom,
      periodTo: row.periodTo,
    };
  });
}

const written = (row: RevenueRowInput) =>
  [
    row.source,
    row.sourceId,
    row.line,
    row.invoice,
    row.subscription,
    row.amountMinor,
    row.currency,
    row.paidAt,
    row.periodFrom,
    row.periodTo,
  ].join(' ');

const SLICE = 250;
const slices = Array.from({ length: 8 }, (_, i) => ({ from: i * SLICE, to: (i + 1) * SLICE - 1 }));

describe('2,000 histories', () => {
  const fake = platformOf(RATES);

  it.each(slices)('2,000 histories, seeds $from to $to: rows and values', async ({ from, to }) => {
    for (let seed = from; seed <= to; seed += 1) {
      const history = historyOf(seed);
      const expected = expectedOf(history);
      const rows = rowsOfHistory(history);
      expect(rows.map(written).sort(), `rows of seed ${seed}`).toEqual(
        expected.rows.map(written).sort(),
      );
      const stored = storedOf(history, rows);
      const values: Record<string, number | null> = {};
      for (const unit of history.units) {
        values[unit.unit] = await countedByProduct(fake, entriesOfUnit(stored, unit), unit);
      }
      expect(values, `values of seed ${seed}`).toEqual(expected.values);
    }
  });
});

describe('countedMinor', () => {
  const entry = {
    amountMinor: Number.MAX_SAFE_INTEGER,
    currency: 'EUR',
    paidAt: '2025-06-02T00:00:00.000Z',
    periodFrom: '2025-06-02T00:00:00.000Z',
    periodTo: '2025-06-03T00:00:00.000Z',
  };
  const window = { seenAt: '2025-06-02T00:00:00.000Z', afterHours: 24, currency: 'EUR' };

  it('refuses a value a JavaScript number cannot hold', () => {
    expect(countedMinor([entry], window, () => null)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => countedMinor([entry, entry], window, () => null)).toThrow(RangeError);
  });

  it('asks for no rate for a row without a day in common with the goal', () => {
    const before = { ...entry, currency: 'USD' };
    const later = { ...window, seenAt: '2025-07-01T00:00:00.000Z' };
    expect(countedMinor([before], later, () => null)).toBe(0);
  });

  it('reads a row in the unit Stripe counts its currency in (M11)', () => {
    // No decimals, three, and two for all others: also for those the platform gives none.
    expect(['JPY', 'KRW', 'XOF'].map(stripeDigits)).toEqual([0, 0, 0]);
    expect(['KWD', 'BHD', 'TND'].map(stripeDigits)).toEqual([3, 3, 3]);
    expect(['EUR', 'HUF', 'ISK', 'UGX', 'COP', 'IDR'].map(stripeDigits)).toEqual([
      2, 2, 2, 2, 2, 2,
    ]);

    const paid = (amountMinor: number, currency: string) => ({ ...entry, amountMinor, currency });
    const goal = (currency: string) => ({ ...window, currency });
    // 5 000.00 Ft at 400 Ft for a euro are 12.50 EUR, not 1 250.00.
    expect(countedMinor([paid(500_000, 'HUF')], goal('EUR'), () => '0.0025')).toBe(1250);
    // 12.50 EUR are 5 000 Ft: the platform has no smaller unit of it.
    expect(countedMinor([paid(1250, 'EUR')], goal('HUF'), () => '400')).toBe(5000);
    // In the goal's own currency no rate is asked, and the unit is still turned: 5 000.49 Ft.
    expect(countedMinor([paid(500_049, 'HUF')], goal('HUF'), () => null)).toBe(5000);
    expect(countedMinor([paid(500_050, 'HUF')], goal('HUF'), () => null)).toBe(5001);
    // Where both count alike nothing changes: yen and Kuwaiti dinars.
    expect(countedMinor([paid(1000, 'JPY')], goal('JPY'), () => null)).toBe(1000);
    expect(countedMinor([paid(1000, 'JPY')], goal('KWD'), () => '0.002')).toBe(2000);
  });
});

describe('referenceRateOn', () => {
  const fake = () =>
    platformOf({
      '2025-03-03': { USD: '2', SEK: '10' },
    });
  const rate = (from: string, to: string, day = '2025-03-03') =>
    referenceRateOn(fake().api, from, to, day);

  it('answers a direct, an inverted and a crossed pair', async () => {
    expect(await rate('EUR', 'USD')).toBe('2');
    expect(await rate('USD', 'EUR')).toBe('0.5');
    expect(await rate('USD', 'SEK')).toBe('5');
    expect(await rate('SEK', 'SEK')).toBe('1');
  });

  it('takes a rate 7 days old and no rate 8 days old', async () => {
    expect(await rate('EUR', 'USD', '2025-03-10')).toBe('2');
    expect(await rate('EUR', 'USD', '2025-03-11')).toBeNull();
  });

  it('answers null for an unknown currency and for a day before every rate', async () => {
    expect(await rate('ISK', 'EUR')).toBeNull();
    expect(await rate('EUR', 'ISK')).toBeNull();
    expect(await rate('USD', 'ISK')).toBeNull();
    expect(await rate('EUR', 'USD', '2025-03-02')).toBeNull();
  });

  it('asks the platform once for one day while the cache is fresh', async () => {
    const platform = fake();
    let time = Date.parse('2025-03-03T12:00:00.000Z');
    const now = () => new Date(time);
    await referenceRateOn(platform.api, 'EUR', 'USD', '2025-03-03', now);
    await referenceRateOn(platform.api, 'EUR', 'SEK', '2025-03-03', now);
    expect(platform.count('fx_rates_on')).toBe(1);
    time += 11 * 60 * 1000;
    await referenceRateOn(platform.api, 'EUR', 'SEK', '2025-03-03', now);
    expect(platform.count('fx_rates_on')).toBe(2);
  });
});
