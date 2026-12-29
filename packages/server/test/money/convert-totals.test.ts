// KE1 (docs/design/part-14.md D9, D10, 4.2 "Conversion in totals", step T14ES10): `convertedTotals`
// behind `records.totals` with `convert`. 1,000 records in four currencies: SEK (the target), KWD
// (three digits) and AED, each with a manual rate to SEK on the asked day, and CLP (no digits) with
// no rate on or before it. None of KWD, AED and CLP is a reference currency of the fake platform
// (nor of `FIXTURE_RATES` in `src/adapters/fx.ts`), and the day is explicit, so no rate another run
// left in `erp_test` can change a result. The expected sums and averages are computed below with
// `BigInt` from the rows and the fixed rate strings, with rounding half away from zero written here,
// independently of `convertEntries` and `convertAmount`; the answers equal them exactly. Plus every
// default and refusal of design 4.2, a grouped total, number measures and counts untouched, the
// currency without a rate in `missing`, no `count` or `sum` in the answer, one rate asked per
// currency, and a client's `moneyCounts` that never reaches the store.
import { readFileSync } from 'node:fs';
import { schemas } from '@erp/api-contract';
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type RecordStore,
  type TotalsOptions,
  type TotalsQuery,
  type TotalsResult,
} from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ConvertTotalsContext,
  type ConvertTotalsInput,
  convertedTotals,
} from '../../src/money/convert-totals.ts';
import type { MoneyCallContext } from '../../src/money/entities.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import { clearReferenceRateCache, type RateQuery } from '../../src/money/rates.ts';
import { type FakePlatform, fakeClock, fakePlatform } from './fakes.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// Every `rateOn` query of the sources `convertedTotals` builds, to prove one question per currency.
const asked = vi.hoisted(() => [] as RateQuery[]);
vi.mock('../../src/money/rates.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/money/rates.ts')>();
  return {
    ...real,
    rateSourceFor: (tenantId: string, deps?: Parameters<typeof real.rateSourceFor>[1]) => {
      const source = real.rateSourceFor(tenantId, deps);
      return {
        rateOn: (q: RateQuery) => {
          asked.push({ ...q });
          return source.rateOn(q);
        },
      };
    },
  };
});

const actor = { userId: newId(), staffId: null, requestId: 'test.money.convert-totals' };
const DAY = '2026-03-04';
const NEXT_DAY = '2026-03-05';
const TARGET = 'SEK';
/** The fixed manual rates to SEK on `DAY`: one unit of the currency is `rate` SEK. */
const RATES: Record<string, string> = { KWD: '33.123456789012', AED: '2.875' };
/** The digits of each currency, written here (ISO 4217), not read from `@erp/money`. */
const DIGITS: Record<string, bigint> = { SEK: 2n, KWD: 3n, AED: 2n, CLP: 0n };
const CURRENCIES = ['SEK', 'KWD', 'AED', 'CLP'] as const;
const CHOICES = ['todo', 'doing', 'done'] as const;
const ROWS = 1000;

const type = sampleSchema().types.find((t) => t.storage === 'json');
if (!type) throw new Error('no json sample type');
const fieldOf = (key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const MONEY = fieldOf('money');
const NUMBER = fieldOf('number');
const CHOICE = fieldOf('choice');

interface Row {
  choice: string;
  money: { currency: string; amount: number } | null;
  number: number;
}

/** The fixed rows: amounts of a linear congruential sequence, both signs, some without money. */
function fixedRows(): Row[] {
  let seed = 20260304n;
  const next = (): bigint => {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) % 2n ** 63n;
    return seed;
  };
  const rows: Row[] = [];
  for (let i = 0; i < ROWS; i += 1) {
    const magnitude = Number(next() % 2_000_000_000n);
    const amount = next() % 5n === 0n ? -magnitude : magnitude;
    rows.push({
      choice: CHOICES[i % 3] as string,
      money: i % 41 === 7 ? null : { currency: CURRENCIES[i % 4] as string, amount: amount || 1 },
      number: (i % 17) - 5,
    });
  }
  return rows;
}

// ---------- the expected values, in `BigInt`, independent of `@erp/money` ----------

const abs = (n: bigint): bigint => (n < 0n ? -n : n);
/** `n ÷ d` rounded half away from zero (`d` positive). */
function halfAway(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  if (2n * abs(r) >= d) return n < 0n ? q - 1n : q + 1n;
  return q;
}
/** A decimal rate string as numerator over a power of ten. */
function fraction(rate: string): { num: bigint; den: bigint } {
  const [whole, part = ''] = rate.split('.');
  return { num: BigInt(`${whole}${part}`), den: 10n ** BigInt(part.length) };
}
/** `sum` minor units of `from` in minor units of `TARGET` at `rate`, rounded half away. */
function toTarget(sum: bigint, from: string, rate: string): bigint {
  const { num, den } = fraction(rate);
  const up = 10n ** (DIGITS[TARGET] as bigint);
  const down = 10n ** (DIGITS[from] as bigint);
  return halfAway(sum * num * up, den * down);
}

interface Expected {
  sum: { currency: string; amount: number }[];
  avg: { currency: string; amount: number }[];
}
/** The converted sum and average of the money field over `rows`. */
function expectedOf(rows: Row[]): Expected {
  const sums = new Map<string, bigint>();
  const counts = new Map<string, bigint>();
  for (const row of rows) {
    if (!row.money) continue;
    const c = row.money.currency;
    sums.set(c, (sums.get(c) ?? 0n) + BigInt(row.money.amount));
    counts.set(c, (counts.get(c) ?? 0n) + 1n);
  }
  let total = sums.get(TARGET) ?? 0n;
  let count = counts.get(TARGET) ?? 0n;
  for (const [code, rate] of Object.entries(RATES)) {
    total += toTarget(sums.get(code) ?? 0n, code, rate);
    count += counts.get(code) ?? 0n;
  }
  const clpSum = sums.get('CLP') ?? 0n;
  const clpCount = counts.get('CLP') ?? 0n;
  return {
    sum: [
      { currency: TARGET, amount: Number(total) },
      { currency: 'CLP', amount: Number(clpSum) },
    ],
    avg: [
      { currency: TARGET, amount: Number(halfAway(total, count)) },
      { currency: 'CLP', amount: Number(halfAway(clpSum, clpCount)) },
    ],
  };
}

// ---------- the tenant ----------

const tenants: TestTenant[] = [];
let db: TenantDb;
let store: RecordStore;
let rows: Row[];
let fake: FakePlatform;
/** Every call of the caller's store: the query and the options. */
let storeCalls: { q: TotalsQuery; options: TotalsOptions | undefined }[];

/** The context of a member of the tenant, with `features` on, over a store that records its calls. */
function contextOf(
  tenantDb: TenantDb,
  features: readonly string[] = ['core', 'money.currencies'],
  recordStore: RecordStore = store,
): ConvertTotalsContext {
  return {
    tenant: { id: tenantDb.tenantId },
    db: tenantDb,
    features,
    store: {
      totals: (q, options) => {
        storeCalls.push({ q: structuredClone(q), options });
        return recordStore.totals(q, options);
      },
    },
  };
}

const convertAt = (
  input: Partial<ConvertTotalsInput> & Pick<ConvertTotalsInput, 'measures' | 'convert'>,
  ctx: ConvertTotalsContext = contextOf(db),
  now = `${DAY}T10:00:00Z`,
) =>
  convertedTotals(ctx, { typeId: type.id, ...input } as ConvertTotalsInput, {
    platform: fake.api,
    now: fakeClock(now).now,
  });

const refusal = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

/** True when no money entry of `result` has a `count` or a `sum` member. */
const noCounts = (result: TotalsResult): boolean =>
  result.groups.every((g) =>
    g.values.every((v) => !Array.isArray(v) || v.every((e) => !('count' in e) && !('sum' in e))),
  );

const SUM_AVG: TotalsQuery['measures'] = [
  { fn: 'count' },
  { fn: 'sum', field: MONEY },
  { fn: 'avg', field: MONEY },
  { fn: 'sum', field: NUMBER },
  { fn: 'avg', field: NUMBER },
];

beforeAll(async () => {
  const t = await createTestTenant();
  tenants.push(t);
  db = getTenantDb(t.tenantId);
  const ctx: MoneyCallContext = { db, actor, tenant: { id: t.tenantId, name: 'KE1' }, limits: {} };
  for (const [base, rate] of Object.entries(RATES)) {
    await setRate(ctx, { base, quote: TARGET, day: DAY, rate });
  }
  // A CLP rate of the next day only: never used for `DAY`.
  await setRate(ctx, { base: 'CLP', quote: TARGET, day: NEXT_DAY, rate: '0.011' });
  await ensureDefaultEntity(db, actor, { name: 'KE1 company', baseCurrency: TARGET });
  rows = fixedRows();
  const values = rows.map((row) => ({
    [CHOICE]: row.choice,
    [NUMBER]: row.number,
    ...(row.money ? { [MONEY]: row.money } : {}),
  }));
  for (let i = 0; i < values.length; i += 25) {
    await Promise.all(values.slice(i, i + 25).map((v) => insertRawRecord(db, type.id, v as never)));
  }
  store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
}, 180_000);

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

beforeEach(() => {
  clearReferenceRateCache();
  fake = fakePlatform();
  // Reference rates of the day for SEK and USD only: no cross rate for KWD, AED or CLP.
  fake.seed(DAY, [
    { currency: 'SEK', rate: '11.214' },
    { currency: 'USD', rate: '1.0865' },
  ]);
  asked.length = 0;
  storeCalls = [];
});

describe('KE1: the converted totals are exact', () => {
  it('1,000 records in four currencies: sum and avg equal the BigInt computation', async () => {
    expect(rows).toHaveLength(ROWS);
    const expected = expectedOf(rows);
    const result = await convertAt({
      measures: [
        { fn: 'sum', field: MONEY },
        { fn: 'avg', field: MONEY },
      ],
      convert: { currency: TARGET, day: DAY },
    });
    expect(result.groups).toEqual([{ key: null, values: [expected.sum, expected.avg] }]);
    // The values of this fixed data set, pinned (the report quotes them).
    expect(expected).toEqual({
      sum: [
        { currency: 'SEK', amount: 1_020_921_858_647 },
        { currency: 'CLP', amount: 155_495_925_407 },
      ],
      avg: [
        { currency: 'SEK', amount: 1_394_701_993 },
        { currency: 'CLP', amount: 639_900_928 },
      ],
    });
    expect(result.conversion).toEqual({
      currency: 'SEK',
      day: DAY,
      rateType: 'spot',
      rates: {
        AED: { rate: '2.875', day: DAY, source: 'manual', stale: false },
        KWD: { rate: '33.123456789012', day: DAY, source: 'manual', stale: false },
      },
      missing: ['CLP'],
    });
    expect(result.truncated).toBe(false);
    expect(noCounts(result)).toBe(true);
    // One rate asked per currency other than the target, of the asked day and rate type.
    expect(asked.map((q) => q.from).sort()).toEqual(['AED', 'CLP', 'KWD']);
    expect(new Set(asked.map((q) => `${q.to}|${q.day}|${q.rateType}`))).toEqual(
      new Set([`SEK|${DAY}|spot`]),
    );
    // The fake platform was the one asked, for the asked day.
    expect(fake.callsOf('fx_rates_on').map((c) => c.args)).toEqual([['ecb', DAY]]);
  });

  it('a grouped total: each group equals the BigInt computation of its rows', async () => {
    const result = await convertAt({
      groupBy: { field: CHOICE },
      measures: [
        { fn: 'sum', field: MONEY },
        { fn: 'avg', field: MONEY },
      ],
      convert: { day: DAY },
    });
    const byKey = new Map(result.groups.map((g) => [g.key, g.values]));
    expect([...byKey.keys()].sort()).toEqual([...CHOICES].sort());
    for (const choice of CHOICES) {
      const expected = expectedOf(rows.filter((r) => r.choice === choice));
      expect(byKey.get(choice), choice).toEqual([expected.sum, expected.avg]);
    }
    // Still one question per currency for the whole answer, not one per group.
    expect(asked).toHaveLength(3);
    expect(result.conversion.missing).toEqual(['CLP']);
    expect(noCounts(result)).toBe(true);
  });

  it('number measures and counts are what the store answers without convert', async () => {
    const plain = await store.totals({
      typeId: type.id,
      groupBy: { field: CHOICE },
      measures: SUM_AVG,
    });
    const result = await convertAt({
      groupBy: { field: CHOICE },
      measures: SUM_AVG,
      convert: { day: DAY },
    });
    expect(result.groups.map((g) => g.key)).toEqual(plain.groups.map((g) => g.key));
    result.groups.forEach((group, i) => {
      const before = plain.groups[i]?.values ?? [];
      expect(group.values[0], 'count').toBe(before[0]);
      expect(group.values[3], 'number sum').toBe(before[3]);
      expect(group.values[4], 'number avg').toBe(before[4]);
      expect(typeof group.values[0]).toBe('number');
    });
    expect(noCounts(result)).toBe(true);
  });
});

describe('KE1: the defaults', () => {
  it('currency: the default entity base currency; day: today in UTC; rate type: spot', async () => {
    const result = await convertAt(
      { measures: [{ fn: 'sum', field: MONEY }], convert: {} },
      contextOf(db),
      `${DAY}T23:59:59Z`,
    );
    expect(result.conversion).toMatchObject({ currency: 'SEK', day: DAY, rateType: 'spot' });
    expect(result.groups[0]?.values[0]).toEqual(expectedOf(rows).sum);
    const next = await convertAt(
      { measures: [{ fn: 'sum', field: MONEY }], convert: {} },
      contextOf(db),
      `${NEXT_DAY}T00:00:00Z`,
    );
    // The next day in UTC, where the CLP rate of that day is used.
    expect(next.conversion.day).toBe(NEXT_DAY);
    expect(next.conversion.rates.CLP).toEqual({
      rate: '0.011',
      day: NEXT_DAY,
      source: 'manual',
      stale: false,
    });
    expect(next.conversion.missing).toEqual([]);
  });

  it('currency: USD in a workspace without a default entity', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const bare = getTenantDb(t.tenantId);
    const bareStore = createRecordStore({
      db: bare,
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
    await insertRawRecord(bare, type.id, { [MONEY]: { currency: 'USD', amount: 250 } } as never);
    const result = await convertAt(
      { measures: [{ fn: 'sum', field: MONEY }], convert: { day: DAY } },
      contextOf(bare, ['money.currencies'], bareStore),
    );
    expect(result.conversion).toEqual({
      currency: 'USD',
      day: DAY,
      rateType: 'spot',
      rates: {},
      missing: [],
    });
    expect(result.groups[0]?.values[0]).toEqual([{ currency: 'USD', amount: 250 }]);
  });

  it('an explicit rate type uses the rates of that type only', async () => {
    const result = await convertAt({
      measures: [{ fn: 'sum', field: MONEY }],
      convert: { currency: TARGET, day: DAY, rateType: 'budget' },
    });
    // No budget rate exists and reference rates are spot only: nothing is converted.
    expect(result.conversion).toMatchObject({ rateType: 'budget', rates: {} });
    expect(result.conversion.missing).toEqual(['AED', 'CLP', 'KWD']);
    expect(fake.count('fx_rates_on')).toBe(0);
    const entries = result.groups[0]?.values[0] as { currency: string }[];
    expect(entries.map((e) => e.currency)).toEqual(['SEK', 'AED', 'CLP', 'KWD']);
  });
});

describe('KE1: the refusals', () => {
  const sum: TotalsQuery['measures'] = [{ fn: 'sum', field: MONEY }];

  it('without the feature money.currencies: convert is not_available and the store is not asked', async () => {
    for (const features of [[], ['core', 'money.entities']]) {
      expect(
        await refusal(() => convertAt({ measures: sum, convert: {} }, contextOf(db, features))),
      ).toEqual([{ path: 'convert', code: 'not_available' }]);
    }
    expect(storeCalls).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('an unknown currency, a day that is not a real day and a bad rate type', async () => {
    for (const currency of ['ABC', 'sek', '']) {
      expect(await refusal(() => convertAt({ measures: sum, convert: { currency } }))).toEqual([
        { path: 'convert.currency', code: 'unknown_currency' },
      ]);
    }
    for (const day of ['2026-02-30', 'yesterday', '2026-3-4', '']) {
      expect(await refusal(() => convertAt({ measures: sum, convert: { day } }))).toEqual([
        { path: 'convert.day', code: 'invalid_value' },
      ]);
    }
    expect(
      await refusal(() => convertAt({ measures: sum, convert: { rateType: 'Bad-Type' } })),
    ).toEqual([{ path: 'convert.rateType', code: 'invalid_rate_type' }]);
    expect(
      await refusal(() =>
        convertAt({ measures: sum, convert: { currency: 'ABC', day: '2026-13-01' } }),
      ),
    ).toEqual([
      { path: 'convert.currency', code: 'unknown_currency' },
      { path: 'convert.day', code: 'invalid_value' },
    ]);
    expect(storeCalls).toEqual([]);
  });

  it('a converted amount beyond a safe integer is out_of_range, not a failed call', async () => {
    // A rate of its own type, so no other case sees it: 99,999,999,999 SEK per KWD turns the KWD
    // sum of the rows into far more SEK minor units than a safe integer holds.
    const ctx: MoneyCallContext = {
      db,
      actor,
      tenant: { id: db.tenantId, name: 'KE1' },
      limits: {},
    };
    await setRate(ctx, {
      rateType: 'ke1_huge',
      base: 'KWD',
      quote: TARGET,
      day: DAY,
      rate: '99999999999',
    });
    for (const measures of [sum, [{ fn: 'avg', field: MONEY }] as TotalsQuery['measures']]) {
      expect(
        await refusal(() =>
          convertAt({ measures, convert: { currency: TARGET, day: DAY, rateType: 'ke1_huge' } }),
        ),
      ).toEqual([{ path: 'convert', code: 'out_of_range' }]);
    }
  });

  it("the store's own refusal passes unchanged", async () => {
    const q = { typeId: type.id, measures: [{ fn: 'sum', field: CHOICE }] } as TotalsQuery;
    const plain = await refusal(() => store.totals(q));
    expect(plain).toEqual([{ path: 'measures', code: 'not_totalable' }]);
    expect(await refusal(() => convertAt({ ...q, convert: { day: DAY } }))).toEqual(plain);
  });
});

describe('KE1: moneyCounts is server-only', () => {
  it('the store is asked with moneyCounts and the fresh option, whatever the input held', async () => {
    const input = {
      measures: [{ fn: 'avg', field: MONEY }],
      convert: { day: DAY },
      fresh: true,
      moneyCounts: false,
    } as unknown as ConvertTotalsInput;
    const result = await convertAt(input);
    expect(storeCalls).toHaveLength(1);
    expect(storeCalls[0]?.q).toEqual({
      typeId: type.id,
      measures: [{ fn: 'avg', field: MONEY }],
      moneyCounts: true,
    });
    expect(storeCalls[0]?.options).toEqual({ fresh: true });
    expect(result.groups[0]?.values[0]).toEqual(expectedOf(rows).avg);
    expect(result).not.toHaveProperty('fresh');
  });

  it("the API schema drops a client's moneyCounts and never names it", () => {
    const input = schemas.totalsQuerySchema.parse({
      typeId: type.id,
      measures: [{ fn: 'count' }],
      convert: { currency: 'SEK' },
      moneyCounts: true,
    });
    expect(input).not.toHaveProperty('moneyCounts');
    expect(input.convert).toEqual({ currency: 'SEK' });
    // `convert` is strict: an unknown member is refused, not dropped.
    expect(
      schemas.totalsQuerySchema.safeParse({
        typeId: type.id,
        measures: [{ fn: 'count' }],
        convert: { moneyCounts: true },
      }).success,
    ).toBe(false);
    const source = readFileSync(
      new URL('../../../api-contract/src/schemas/records.ts', import.meta.url),
      'utf8',
    );
    expect(source.includes('moneyCounts')).toBe(false);
  });
});
