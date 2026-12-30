// `ratesTable` behind `money.rates.table` (docs/design/part-14.md 4.3 and 4.4, step T14ES08): the
// defaults (base from the default entity, `USD` without one, today from the clock, `spot`), a manual
// rate over the reference rate of the same day, a currency without any rate in `missing`, a stale
// rate marked, the refusals, and a `budget` table of manual rates only. Reference rates come from a
// fake platform and every day is explicit or from a fake clock, so no rate another run left in
// `erp_test` can change a result. KWD has no rate in any fixture or fake, so it is always missing.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrencies } from '../../src/money/currencies.ts';
import type { MoneyCallContext } from '../../src/money/entities.ts';
import { type RateInput, setRate } from '../../src/money/manual-rates.ts';
import { clearReferenceRateCache } from '../../src/money/rates.ts';
import { type RatesTableInput, ratesTable } from '../../src/money/rates-table.ts';
import { type FakePlatform, fakeClock, fakePlatform } from './fakes.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const actor = { userId: newId(), staffId: null, requestId: 'test.money.rates-table' };
const tenants: TestTenant[] = [];

interface Fresh {
  ctx: MoneyCallContext;
  db: TenantDb;
}

/** A tenant with the currencies list, a default entity of `entityBase` (none when null), rates. */
async function freshTenant(opts: {
  currencies: string[];
  entityBase?: string | null;
  rates?: RateInput[];
}): Promise<Fresh> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const ctx: MoneyCallContext = {
    db,
    actor,
    tenant: { id: t.tenantId, name: 'Workspace' },
    limits: {},
  };
  await setCurrencies(ctx, opts.currencies);
  if (opts.entityBase) {
    await ensureDefaultEntity(db, actor, { name: 'Company', baseCurrency: opts.entityBase });
  }
  for (const input of opts.rates ?? []) await setRate(ctx, input);
  return { ctx, db };
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

let fake: FakePlatform;
beforeEach(() => {
  clearReferenceRateCache();
  fake = fakePlatform();
});

/** 2 USD and 10 SEK per EUR on the day (USD to EUR is exactly 0.5, SEK to EUR 0.1). */
const seedDay = (day: string) =>
  fake.seed(day, [
    { currency: 'USD', rate: '2' },
    { currency: 'SEK', rate: '10' },
    { currency: 'NOK', rate: '8' },
  ]);

const table = (f: Fresh, input: RatesTableInput = {}, now = '2025-03-05T10:00:00Z') =>
  ratesTable(f.ctx, input, { platform: fake.api, now: fakeClock(now).now });

const refusal = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

describe('ratesTable: the defaults', () => {
  it('takes the base of the default entity, today from the clock and the spot rate type', async () => {
    const f = await freshTenant({ currencies: ['EUR', 'USD', 'SEK', 'KWD'], entityBase: 'EUR' });
    seedDay('2025-03-05');
    const answer = await table(f);
    expect(answer).toEqual({
      base: 'EUR',
      day: '2025-03-05',
      rateType: 'spot',
      rates: {
        USD: { rate: '0.5', day: '2025-03-05', source: 'ecb', stale: false },
        SEK: { rate: '0.1', day: '2025-03-05', source: 'ecb', stale: false },
      },
      missing: ['KWD'],
    });
    // The base itself is in neither `rates` nor `missing`.
    expect(answer.rates).not.toHaveProperty('EUR');
    expect(answer.missing).not.toContain('EUR');
    // One day asked of the platform: the day of the clock.
    expect(fake.callsOf('fx_rates_on').map((c) => c.args)).toEqual([['ecb', '2025-03-05']]);
  });

  it('uses USD without a default entity', async () => {
    const f = await freshTenant({ currencies: ['USD', 'EUR', 'KWD'], entityBase: null });
    seedDay('2025-03-05');
    const answer = await table(f);
    expect(answer.base).toBe('USD');
    expect(answer.rates).toEqual({
      EUR: { rate: '2', day: '2025-03-05', source: 'ecb', stale: false },
    });
    expect(answer.missing).toEqual(['KWD']);
  });

  it('takes today in UTC from the clock, not the local day', async () => {
    const f = await freshTenant({ currencies: ['USD', 'EUR'] });
    const answer = await table(f, {}, '2025-03-05T23:59:59Z');
    expect(answer.day).toBe('2025-03-05');
    const next = await table(f, {}, '2025-03-06T00:00:00Z');
    expect(next.day).toBe('2025-03-06');
  });

  it('an explicit base, day and rate type replace the defaults', async () => {
    const f = await freshTenant({ currencies: ['EUR', 'USD', 'SEK'], entityBase: 'EUR' });
    seedDay('2025-03-04');
    const answer = await table(f, { base: 'USD', day: '2025-03-04', rateType: 'spot' });
    expect(answer.base).toBe('USD');
    expect(answer.day).toBe('2025-03-04');
    expect(Object.keys(answer.rates).sort()).toEqual(['EUR', 'SEK']);
  });
});

describe('ratesTable: manual and reference rates', () => {
  it('a manual rate beats the reference rate of the same day', async () => {
    const f = await freshTenant({
      currencies: ['USD', 'SEK', 'EUR'],
      rates: [{ base: 'USD', quote: 'SEK', day: '2025-03-05', rate: '4' }],
    });
    seedDay('2025-03-05');
    const answer = await table(f, { base: 'USD', day: '2025-03-05' });
    // 1 SEK = 1/4 USD from the reversed manual rate, not 0.2 USD from the reference rates.
    expect(answer.rates.SEK).toEqual({
      rate: '0.25',
      day: '2025-03-05',
      source: 'manual',
      stale: false,
    });
    expect(answer.rates.EUR).toMatchObject({ rate: '2', source: 'ecb' });
    expect(answer.missing).toEqual([]);
  });

  it('a currency without any rate is missing, sorted', async () => {
    const f = await freshTenant({ currencies: ['USD', 'SEK', 'KWD', 'BHD', 'EUR'] });
    seedDay('2025-03-05');
    const answer = await table(f, { base: 'USD', day: '2025-03-05' });
    expect(Object.keys(answer.rates).sort()).toEqual(['EUR', 'SEK']);
    expect(answer.missing).toEqual(['BHD', 'KWD']);
  });

  it('marks a stale rate with its own day', async () => {
    const f = await freshTenant({
      currencies: ['USD', 'SEK'],
      rates: [{ base: 'USD', quote: 'SEK', day: '2025-02-20', rate: '10' }],
    });
    const answer = await table(f, { base: 'USD', day: '2025-03-05' });
    expect(answer.rates.SEK).toEqual({
      rate: '0.1',
      day: '2025-02-20',
      source: 'manual',
      stale: true,
    });
    const fresh = await table(f, { base: 'USD', day: '2025-02-22' });
    expect(fresh.rates.SEK).toMatchObject({ day: '2025-02-20', stale: false });
  });

  it('a budget table shows manual rates of that type only', async () => {
    const f = await freshTenant({
      currencies: ['USD', 'SEK', 'NOK', 'EUR'],
      rates: [
        { rateType: 'budget', base: 'USD', quote: 'NOK', day: '2025-03-05', rate: '10' },
        { base: 'USD', quote: 'SEK', day: '2025-03-05', rate: '5' },
      ],
    });
    seedDay('2025-03-05');
    const answer = await table(f, { base: 'USD', day: '2025-03-05', rateType: 'budget' });
    expect(answer.rateType).toBe('budget');
    expect(answer.rates).toEqual({
      NOK: { rate: '0.1', day: '2025-03-05', source: 'manual', stale: false },
    });
    expect(answer.missing).toEqual(['EUR', 'SEK']);
    // A budget table never asks for reference rates.
    expect(fake.count('fx_rates_on')).toBe(0);
  });
});

describe('ratesTable: refusals', () => {
  it('refuses an unknown base', async () => {
    const f = await freshTenant({ currencies: ['USD'] });
    for (const base of ['QQQ', 'usd', 'US', '']) {
      expect(await refusal(() => table(f, { base })), base).toEqual([
        { path: 'base', code: 'unknown_currency' },
      ]);
    }
  });

  it('refuses a bad day', async () => {
    const f = await freshTenant({ currencies: ['USD'] });
    for (const day of ['2025-02-30', '2025-13-01', 'yesterday', '2025-3-5', '']) {
      expect(await refusal(() => table(f, { day })), day).toEqual([
        { path: 'day', code: 'invalid_value' },
      ]);
    }
  });

  it('refuses a bad rate type and lists every issue at once', async () => {
    const f = await freshTenant({ currencies: ['USD'] });
    expect(await refusal(() => table(f, { rateType: 'Spot!' }))).toEqual([
      { path: 'rateType', code: 'invalid_rate_type' },
    ]);
    expect(await refusal(() => table(f, { base: 'QQQ', day: 'x', rateType: '9' }))).toEqual([
      { path: 'base', code: 'unknown_currency' },
      { path: 'day', code: 'invalid_value' },
      { path: 'rateType', code: 'invalid_rate_type' },
    ]);
    expect(fake.calls).toEqual([]);
  });
});
