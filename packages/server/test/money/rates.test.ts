// The rate source (docs/design/part-14.md D8 and 4.2 "Rate source", step T14ES07): equal
// currencies without a read; the tenant's manual rate direct and reversed; the reference rate
// direct both ways and crossed through EUR (exact to 12 digits); the ties of D8; stale after more
// than 7 days; a rate type other than `spot` without reference rates; `null` when nothing exists;
// the cache of reference rows (one platform call per day for ten minutes, a failed call not kept,
// at most a few hundred days, keys and values without a tenant); the validation of the query.
// Reference rates always come from a fake platform with explicit days, never from `erp_test`;
// manual rows are real rows of fresh test tenants.
import {
  type FxRateRow,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoneyCallContext } from '../../src/money/entities.ts';
import { type RateInput, setRate } from '../../src/money/manual-rates.ts';
import {
  clearReferenceRateCache,
  type RateQuery,
  REFERENCE_CACHE_MAX_KEYS,
  REFERENCE_CACHE_TTL_MS,
  rateSourceFor,
  referenceRateCacheEntries,
} from '../../src/money/rates.ts';
import { type FakePlatform, fakePlatform } from './fakes.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const actor = { userId: newId(), staffId: null, requestId: 'test.money.rate-source' };
const tenants: TestTenant[] = [];

async function freshTenant(rates: RateInput[] = []): Promise<{ t: TestTenant; db: TenantDb }> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const ctx: MoneyCallContext = {
    db,
    actor,
    tenant: { id: t.tenantId, name: 'Workspace' },
    limits: {},
  };
  for (const input of rates) await setRate(ctx, input);
  return { t, db };
}

/** A settable clock for the cache. */
function clock(start = Date.UTC(2026, 0, 1, 12, 0, 0)) {
  let time = start;
  return {
    now: () => new Date(time),
    advance(ms: number) {
      time += ms;
    },
  };
}

/** A tenant handle with no rows, for the cache cases that need no database. */
const emptyDb: TenantDb = {
  tenantId: '00000000-0000-4000-8000-0000000000aa',
  read: (fn) =>
    fn({ tenantId: '00000000-0000-4000-8000-0000000000aa', query: async () => [] } as never),
};
/** A tenant handle that must never be read. */
const unreadDb: TenantDb = {
  tenantId: '00000000-0000-4000-8000-0000000000bb',
  read: () => {
    throw new Error('the tenant handle was read');
  },
};

const refusal = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

let manual: { t: TestTenant; db: TenantDb };
let empty: { t: TestTenant; db: TenantDb };

beforeAll(async () => {
  manual = await freshTenant([
    // Direct, with a later row that must be ignored for an earlier asked day.
    { base: 'USD', quote: 'SEK', day: '2025-03-03', rate: '10.5' },
    { base: 'USD', quote: 'SEK', day: '2025-03-10', rate: '12' },
    // Reversed only.
    { base: 'GBP', quote: 'JPY', day: '2025-03-03', rate: '190' },
    // Manual over reference on the same day.
    { base: 'EUR', quote: 'CHF', day: '2025-03-03', rate: '0.95' },
    // Direct over reversed on the same day.
    { base: 'AUD', quote: 'CAD', day: '2025-03-03', rate: '0.9' },
    { base: 'CAD', quote: 'AUD', day: '2025-03-03', rate: '1.2' },
    // A later reference day over an older manual day.
    { base: 'EUR', quote: 'DKK', day: '2025-03-03', rate: '7.5' },
    // Another rate type.
    { rateType: 'budget', base: 'USD', quote: 'NOK', day: '2025-03-03', rate: '11' },
  ]);
  empty = await freshTenant();
}, 120_000);

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

let fake: FakePlatform;
beforeEach(() => {
  clearReferenceRateCache();
  fake = fakePlatform();
});

const ask = (db: TenantDb, q: RateQuery, platform = fake.api) =>
  rateSourceFor(db.tenantId, { db, platform }).rateOn(q);

describe('rateSourceFor: same currency', () => {
  it('answers 1 for equal currencies without a read', async () => {
    const source = rateSourceFor(unreadDb.tenantId, { db: unreadDb, platform: fake.api });
    expect(await source.rateOn({ from: 'SEK', to: 'SEK', day: '2025-03-05' })).toEqual({
      rate: '1',
      day: '2025-03-05',
      source: 'same',
      stale: false,
    });
    expect(
      await source.rateOn({ from: 'KWD', to: 'KWD', day: '2025-03-05', rateType: 'budget' }),
    ).toEqual({ rate: '1', day: '2025-03-05', source: 'same', stale: false });
    expect(fake.calls).toEqual([]);
  });
});

describe('rateSourceFor: manual rates', () => {
  it('uses the latest manual row on or before the day, as text', async () => {
    expect(await ask(manual.db, { from: 'USD', to: 'SEK', day: '2025-03-05' })).toEqual({
      rate: '10.5',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
    expect(await ask(manual.db, { from: 'USD', to: 'SEK', day: '2025-03-10' })).toEqual({
      rate: '12',
      day: '2025-03-10',
      source: 'manual',
      stale: false,
    });
    expect(await ask(manual.db, { from: 'USD', to: 'SEK', day: '2025-03-02' })).toBeNull();
  });

  it('uses the manual row of the reversed pair, inverted to 12 digits', async () => {
    expect(await ask(manual.db, { from: 'JPY', to: 'GBP', day: '2025-03-04' })).toEqual({
      rate: '0.005263157895',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
    expect(await ask(manual.db, { from: 'GBP', to: 'JPY', day: '2025-03-04' })).toEqual({
      rate: '190',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
  });

  it("never answers with another tenant's manual row", async () => {
    expect(await ask(empty.db, { from: 'USD', to: 'SEK', day: '2025-03-05' })).toBeNull();
  });
});

describe('rateSourceFor: reference rates', () => {
  it('answers EUR to a currency and back from the rows of the day', async () => {
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    expect(await ask(empty.db, { from: 'EUR', to: 'USD', day: '2025-03-03' })).toEqual({
      rate: '1.0876',
      day: '2025-03-03',
      source: 'ecb',
      stale: false,
    });
    expect(await ask(empty.db, { from: 'USD', to: 'EUR', day: '2025-03-04' })).toEqual({
      rate: '0.919455682236',
      day: '2025-03-03',
      source: 'ecb',
      stale: false,
    });
  });

  it('crosses two currencies through EUR with the rates of one day, exact to 12 digits', async () => {
    fake.seed('2025-03-03', [
      { currency: 'USD', rate: '1.0876' },
      { currency: 'SEK', rate: '11.2345' },
    ]);
    // A later day with only one side: `fx_rates_on` answers that day alone, so no cross rate.
    fake.seed('2025-03-04', [{ currency: 'USD', rate: '1.09' }]);
    expect(await ask(empty.db, { from: 'USD', to: 'SEK', day: '2025-03-03' })).toEqual({
      rate: '10.329624862082',
      day: '2025-03-03',
      source: 'ecb',
      stale: false,
    });
    expect(await ask(empty.db, { from: 'USD', to: 'SEK', day: '2025-03-05' })).toBeNull();
  });

  it('is stale after more than 7 days, not at 7', async () => {
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    const at7 = await ask(empty.db, { from: 'EUR', to: 'USD', day: '2025-03-10' });
    expect(at7).toEqual({ rate: '1.0876', day: '2025-03-03', source: 'ecb', stale: false });
    const at8 = await ask(empty.db, { from: 'EUR', to: 'USD', day: '2025-03-11' });
    expect(at8).toEqual({ rate: '1.0876', day: '2025-03-03', source: 'ecb', stale: true });
  });

  it('is null when nothing exists for the pair', async () => {
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    expect(await ask(manual.db, { from: 'KWD', to: 'USD', day: '2025-03-05' })).toBeNull();
    expect(await ask(manual.db, { from: 'EUR', to: 'KWD', day: '2025-03-05' })).toBeNull();
    expect(await ask(manual.db, { from: 'USD', to: 'KWD', day: '2025-03-05' })).toBeNull();
    expect(await ask(manual.db, { from: 'EUR', to: 'USD', day: '2025-03-02' })).toBeNull();
  });
});

describe('rateSourceFor: the ties of D8', () => {
  it('a manual rate wins over the reference rate of the same day', async () => {
    fake.seed('2025-03-03', [{ currency: 'CHF', rate: '0.94' }]);
    expect(await ask(manual.db, { from: 'EUR', to: 'CHF', day: '2025-03-05' })).toEqual({
      rate: '0.95',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
  });

  it('a direct manual rate wins over a reversed one of the same day', async () => {
    expect(await ask(manual.db, { from: 'AUD', to: 'CAD', day: '2025-03-03' })).toEqual({
      rate: '0.9',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
    expect(await ask(manual.db, { from: 'CAD', to: 'AUD', day: '2025-03-03' })).toEqual({
      rate: '1.2',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
  });

  it('a later reference day wins over an older manual day', async () => {
    fake.seed('2025-03-04', [{ currency: 'DKK', rate: '7.46' }]);
    expect(await ask(manual.db, { from: 'EUR', to: 'DKK', day: '2025-03-05' })).toEqual({
      rate: '7.46',
      day: '2025-03-04',
      source: 'ecb',
      stale: false,
    });
    // On the manual day itself the reference day is later than asked, so the manual rate holds.
    expect(await ask(manual.db, { from: 'EUR', to: 'DKK', day: '2025-03-03' })).toEqual({
      rate: '7.5',
      day: '2025-03-03',
      source: 'manual',
      stale: false,
    });
  });
});

describe('rateSourceFor: other rate types', () => {
  it('a budget rate uses manual rows only and never asks for reference rates', async () => {
    fake.seed('2025-03-03', [
      { currency: 'USD', rate: '1.0876' },
      { currency: 'NOK', rate: '11.5' },
    ]);
    expect(
      await ask(manual.db, { from: 'USD', to: 'NOK', day: '2025-03-05', rateType: 'budget' }),
    ).toEqual({ rate: '11', day: '2025-03-03', source: 'manual', stale: false });
    expect(
      await ask(manual.db, { from: 'EUR', to: 'USD', day: '2025-03-05', rateType: 'budget' }),
    ).toBeNull();
    // The spot rows of the tenant are not budget rows.
    expect(
      await ask(manual.db, { from: 'USD', to: 'SEK', day: '2025-03-05', rateType: 'budget' }),
    ).toBeNull();
    expect(fake.count('fx_rates_on')).toBe(0);
  });
});

describe('rateSourceFor: the cache of reference rows', () => {
  it('two queries of one day call fx_rates_on once, again after ten minutes', async () => {
    fake.seed('2025-03-03', [
      { currency: 'USD', rate: '1.0876' },
      { currency: 'SEK', rate: '11.2345' },
    ]);
    const time = clock();
    const source = rateSourceFor(manual.t.tenantId, {
      db: manual.db,
      platform: fake.api,
      now: time.now,
    });
    const q = { from: 'EUR', to: 'USD', day: '2025-03-05' };
    await source.rateOn(q);
    await source.rateOn({ from: 'USD', to: 'SEK', day: '2025-03-05' });
    expect(fake.count('fx_rates_on')).toBe(1);
    expect(fake.callsOf('fx_rates_on')[0]?.args).toEqual(['ecb', '2025-03-05']);

    // Another source of another tenant on the same platform shares the rows of the day.
    const other = rateSourceFor(empty.t.tenantId, {
      db: empty.db,
      platform: fake.api,
      now: time.now,
    });
    expect((await other.rateOn(q))?.rate).toBe('1.0876');
    expect(fake.count('fx_rates_on')).toBe(1);

    time.advance(REFERENCE_CACHE_TTL_MS - 1);
    await source.rateOn(q);
    expect(fake.count('fx_rates_on')).toBe(1);
    time.advance(1);
    await source.rateOn(q);
    expect(fake.count('fx_rates_on')).toBe(2);

    // Another asked day is another key.
    await source.rateOn({ ...q, day: '2025-03-06' });
    expect(fake.count('fx_rates_on')).toBe(3);

    const entries = referenceRateCacheEntries(fake.api);
    expect(entries.map((e) => e.key)).toEqual(['ecb|2025-03-05', 'ecb|2025-03-06']);
    const text = JSON.stringify(entries);
    for (const t of [manual.t, empty.t]) expect(text).not.toContain(t.tenantId);
    // Reference rows only: no manual rate of the tenant (10.5, 12, 190, ...).
    for (const entry of entries) {
      expect(entry.rows).toEqual([
        { day: '2025-03-03', base: 'EUR', currency: 'SEK', rate: '11.2345' },
        { day: '2025-03-03', base: 'EUR', currency: 'USD', rate: '1.0876' },
      ]);
    }
    // The process-wide cache was not touched by an injected platform.
    expect(referenceRateCacheEntries()).toEqual([]);
  });

  it('a failed platform call is not cached', async () => {
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    const source = rateSourceFor(emptyDb.tenantId, { db: emptyDb, platform: fake.api });
    const q = { from: 'EUR', to: 'USD', day: '2025-03-05' };
    fake.failOn.set('fx_rates_on', new Error('platform down'));
    await expect(source.rateOn(q)).rejects.toThrow('platform down');
    expect(referenceRateCacheEntries(fake.api)).toEqual([]);
    fake.failOn.delete('fx_rates_on');
    expect((await source.rateOn(q))?.rate).toBe('1.0876');
    expect(fake.count('fx_rates_on')).toBe(2);
    await source.rateOn(q);
    expect(fake.count('fx_rates_on')).toBe(2);
  });

  it('each injected platform has a cache of its own', async () => {
    const second = fakePlatform();
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    second.seed('2025-03-03', [{ currency: 'USD', rate: '1.5' }]);
    const q = { from: 'EUR', to: 'USD', day: '2025-03-05' };
    expect((await ask(emptyDb, q))?.rate).toBe('1.0876');
    expect((await ask(emptyDb, q, second.api))?.rate).toBe('1.5');
    expect(second.count('fx_rates_on')).toBe(1);
  });

  it('keeps at most a few hundred days, dropping the oldest', async () => {
    const source = rateSourceFor(emptyDb.tenantId, { db: emptyDb, platform: fake.api });
    const start = Date.UTC(2024, 0, 1);
    const dayOf = (i: number) => new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    for (let i = 0; i <= REFERENCE_CACHE_MAX_KEYS; i++) {
      await source.rateOn({ from: 'EUR', to: 'USD', day: dayOf(i) });
    }
    const keys = referenceRateCacheEntries(fake.api).map((e) => e.key);
    expect(keys).toHaveLength(REFERENCE_CACHE_MAX_KEYS);
    expect(keys[0]).toBe(`ecb|${dayOf(1)}`);
    expect(keys.at(-1)).toBe(`ecb|${dayOf(REFERENCE_CACHE_MAX_KEYS)}`);
    const calls = fake.count('fx_rates_on');
    await source.rateOn({ from: 'EUR', to: 'USD', day: dayOf(0) });
    expect(fake.count('fx_rates_on')).toBe(calls + 1);
  });

  it('clearReferenceRateCache empties the caches', async () => {
    fake.seed('2025-03-03', [{ currency: 'USD', rate: '1.0876' }]);
    await ask(emptyDb, { from: 'EUR', to: 'USD', day: '2025-03-05' });
    expect(referenceRateCacheEntries(fake.api)).toHaveLength(1);
    clearReferenceRateCache();
    expect(referenceRateCacheEntries(fake.api)).toEqual([]);
  });

  it('without injected deps uses getTenantDb, platformApi and the process-wide cache', async () => {
    // KWD and BHD are outside the fixture rates of `erp_test`, so the answer does not depend on
    // what other runs stored: no reference rate and no manual row of this tenant.
    const source = rateSourceFor(empty.t.tenantId);
    expect(await source.rateOn({ from: 'KWD', to: 'BHD', day: '2025-03-05' })).toBeNull();
    const entries = referenceRateCacheEntries();
    expect(entries.map((e) => e.key)).toEqual(['ecb|2025-03-05']);
    expect(entries[0]?.rows.some((r) => r.currency === 'KWD' || r.currency === 'BHD')).toBe(false);
    expect(JSON.stringify(entries)).not.toContain(empty.t.tenantId);
    // The tenant's own manual row is read through its handle: the default source finds it.
    expect(
      await rateSourceFor(manual.t.tenantId).rateOn({
        from: 'USD',
        to: 'NOK',
        day: '2025-03-05',
        rateType: 'budget',
      }),
    ).toEqual({ rate: '11', day: '2025-03-03', source: 'manual', stale: false });
    clearReferenceRateCache();
    expect(referenceRateCacheEntries()).toEqual([]);
  });
});

describe('rateSourceFor: the query', () => {
  const source = () => rateSourceFor(unreadDb.tenantId, { db: unreadDb, platform: fake.api });

  it.each([
    [{ from: 'usd', to: 'SEK', day: '2025-03-05' }, ['from']],
    [{ from: 'USD', to: 'SE', day: '2025-03-05' }, ['to']],
    [{ from: 'USD', to: 'SEK', day: '2025-02-30' }, ['day']],
    [{ from: 'USD', to: 'SEK', day: '2025-3-05' }, ['day']],
    [{ from: 'USD', to: 'SEK', day: '2025-03-05T00:00:00Z' }, ['day']],
    [{ from: 'USD', to: 'SEK', day: '2025-03-05', rateType: 'Budget' }, ['rateType']],
    [{ from: 'USD', to: 'SEK', day: '2025-03-05', rateType: '' }, ['rateType']],
    [{ from: 'USD', to: 'SEK', day: '2025-03-05', rateType: 'a'.repeat(21) }, ['rateType']],
    [{ from: 1, to: null, day: 20250305, rateType: 7 }, ['from', 'to', 'day', 'rateType']],
    [{ from: 'EURO', to: 'EURO', day: '2025-03-05' }, ['from', 'to']],
  ])('refuses %j', async (q, paths) => {
    expect(await refusal(() => source().rateOn(q as unknown as RateQuery))).toEqual(
      paths.map((path) => ({ path, code: 'invalid_value' })),
    );
    expect(fake.calls).toEqual([]);
  });

  it('takes a real day and a rate type of the column form', async () => {
    fake.seed('2024-02-29', [{ currency: 'USD', rate: '1.08' }]);
    const answer = await rateSourceFor(emptyDb.tenantId, {
      db: emptyDb,
      platform: fake.api,
    }).rateOn({ from: 'EUR', to: 'USD', day: '2024-02-29', rateType: 'spot' });
    expect(answer).toEqual({ rate: '1.08', day: '2024-02-29', source: 'ecb', stale: false });
    const rows: FxRateRow[] = referenceRateCacheEntries(fake.api)[0]?.rows ?? [];
    expect(rows).toHaveLength(1);
  });
});
