// Manual exchange rates (docs/design/part-14.md 4.2 "Manual rates", step T14ES06): every rule with
// its error code and path, the upsert (insert, then update of rate, note and updated_at, keeping
// created_by; a note that is not sent stays), audit rows and events of set and remove, NOT_FOUND
// for a key the tenant has no row for (another tenant's key alike), the trimmed rate text, and
// `listRates`: newest day first, the filters, three pages without a row twice, a tampered cursor
// refused.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { MoneyCallContext } from '../../src/money/entities.ts';
import {
  encodeRateCursor,
  isRateDay,
  listRates,
  type ManualRate,
  MoneyRateNotFound,
  type RateInput,
  removeRate,
  setRate,
} from '../../src/money/manual-rates.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.money.rates' };
const tenants: TestTenant[] = [];

async function fresh(): Promise<{ t: TestTenant; db: TenantDb; ctx: MoneyCallContext }> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace' }, limits: {} } };
}

const admin = <T = Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  commit = false,
) => inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

const auditOf = (t: TestTenant) =>
  admin<{ action: string; object_kind: string; object_id: string; detail: unknown }>(
    t,
    `select action, object_kind, object_id, detail from tenant.audit_log
      where object_kind = 'exchange_rate' order by at, id`,
  );
type Detail = { changes: Record<'rate' | 'note', [string | null, string | null]> };
const eventsOf = (t: TestTenant) =>
  admin<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from tenant.outbox where topic like 'money.rate%' order by id`,
  );
const storedRows = (t: TestTenant) =>
  admin<{ rate_type: string; base: string; quote: string; day: string; rate: string }>(
    t,
    `select rate_type, base, quote, day::text as day, rate::text as rate
       from tenant.exchange_rates order by day, base, quote, rate_type`,
  );

/** `{ path, code }` of a ValidationError, `NOT_FOUND` for a missing row, else the error. */
const refusal = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => ({ path, code }))
        : e instanceof MoneyRateNotFound
          ? 'NOT_FOUND'
          : e,
  );

const rate = (over: Partial<RateInput> = {}): RateInput => ({
  base: 'USD',
  quote: 'SEK',
  day: '2026-03-02',
  rate: '10.5',
  ...over,
});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('isRateDay', () => {
  it.each([
    ['2026-02-28', true],
    ['2024-02-29', true],
    ['1990-01-01', true],
    ['2100-12-31', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-04-31', false],
    ['1989-12-31', false],
    ['2101-01-01', false],
    ['2026-1-01', false],
    ['20260101', false],
    ['2026-01-01T00:00:00Z', false],
    [20260101, false],
  ])('%s is a rate day: %s', (day, ok) => {
    expect(isRateDay(day)).toBe(ok);
  });
});

describe('setRate', () => {
  it('inserts a row: normalized rate, spot by default, the caller as creator, audit and event', async () => {
    const { t, ctx } = await fresh();
    const stored = await setRate(ctx, rate({ rate: '010.50', note: '  from the bank  ' }));
    expect(stored).toEqual({
      rateType: 'spot',
      base: 'USD',
      quote: 'SEK',
      day: '2026-03-02',
      rate: '10.5',
      note: 'from the bank',
      createdBy: actor.userId,
      updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    } satisfies ManualRate);
    expect(await storedRows(t)).toEqual([
      { rate_type: 'spot', base: 'USD', quote: 'SEK', day: '2026-03-02', rate: '10.500000000000' },
    ]);
    expect(await auditOf(t)).toEqual([
      {
        action: 'money.rate.set',
        object_kind: 'exchange_rate',
        object_id: 'spot:USD:SEK:2026-03-02',
        detail: { changes: { rate: [null, '10.5'], note: [null, 'from the bank'] } },
      },
    ]);
    expect(await eventsOf(t)).toEqual([
      {
        topic: 'money.rate.set',
        payload: { rateType: 'spot', base: 'USD', quote: 'SEK', day: '2026-03-02' },
      },
    ]);
  });

  it('updates rate, note and updated_at of the same key and keeps created_by', async () => {
    const { t, ctx } = await fresh();
    const first = await setRate(ctx, rate({ note: 'first' }));
    await pause(5);
    const other = { ...ctx, actor: { ...actor, userId: newId() } };
    const second = await setRate(other, rate({ rate: '11', note: 'second' }));
    expect(second).toMatchObject({ rate: '11', note: 'second', createdBy: actor.userId });
    expect(second.updatedAt > first.updatedAt).toBe(true);
    expect(await storedRows(t)).toHaveLength(1);
    const audit = await auditOf(t);
    expect(audit).toHaveLength(2);
    expect(audit[1]?.detail).toEqual({
      changes: { rate: ['10.5', '11'], note: ['first', 'second'] },
    });
    expect(await eventsOf(t)).toHaveLength(2);
  });

  it('keeps the stored note when none is sent; the audit row shows no change of it', async () => {
    const { t, ctx } = await fresh();
    await setRate(ctx, rate({ note: 'from the bank' }));
    const other = { ...ctx, actor: { ...actor, userId: newId() } };
    expect(await setRate(other, rate({ rate: '11' }))).toMatchObject({
      rate: '11',
      note: 'from the bank',
      createdBy: actor.userId,
    });
    expect((await listRates(ctx)).rates).toMatchObject([{ rate: '11', note: 'from the bank' }]);
    expect((await auditOf(t)).at(-1)?.detail).toEqual({
      changes: { rate: ['10.5', '11'], note: ['from the bank', 'from the bank'] },
    });
  });

  it("clears the note that is sent as '' or as blanks", async () => {
    const { t, ctx } = await fresh();
    for (const note of ['', '   ']) {
      await setRate(ctx, rate({ note: 'from the bank' }));
      expect((await setRate(ctx, rate({ note }))).note).toBe('');
      expect((await listRates(ctx)).rates).toMatchObject([{ note: '' }]);
      expect((await auditOf(t)).at(-1)?.detail).toEqual({
        changes: { rate: ['10.5', '10.5'], note: ['from the bank', ''] },
      });
    }
  });

  it("stores '' for a new row without a note, whatever the rows beside it say", async () => {
    const { t, ctx } = await fresh();
    await setRate(ctx, rate({ note: 'of the day before', day: '2026-03-01' }));
    await setRate(ctx, rate({ note: 'of the budget', rateType: 'budget' }));
    expect((await setRate(ctx, rate())).note).toBe('');
    expect((await auditOf(t)).at(-1)?.detail).toEqual({
      changes: { rate: [null, '10.5'], note: [null, ''] },
    });
  });

  it('keeps the note of another person who writes the same row at the same time', async () => {
    const { t, ctx } = await fresh();
    for (let day = 1; day <= 12; day++) {
      const key = { day: `2026-04-${String(day).padStart(2, '0')}` };
      // On even days the row is there already, on odd ones both make it.
      if (day % 2 === 0) await setRate(ctx, rate({ ...key, note: 'old' }));
      await Promise.all([
        setRate(ctx, rate({ ...key, rate: '11' })),
        setRate(ctx, rate({ ...key, rate: '12', note: 'theirs' })),
      ]);
    }
    const { rates } = await listRates(ctx);
    expect(rates).toHaveLength(12);
    expect(new Set(rates.map((r) => r.note))).toEqual(new Set(['theirs']));
    // Each rate was made once: whoever came second sees the rate and the note of the first as the
    // ones before, so no audit row says that a note was written by somebody who sent none.
    const changes = (await auditOf(t)).map((a) => (a.detail as Detail).changes);
    expect(changes.filter((c) => c.rate[0] === null)).toHaveLength(12);
    for (const c of changes.filter((c) => c.rate[1] === '11' && c.rate[0] !== null)) {
      expect(c.note[1]).toBe(c.note[0]);
    }
  });

  it("neither reads nor changes another tenant's row of the same key", async () => {
    const a = await fresh();
    const b = await fresh();
    await setRate(b.ctx, rate({ rate: '99', note: 'of b' }));
    const before = await listRates(b.ctx);
    expect((await setRate(a.ctx, rate())).note).toBe('');
    expect((await setRate(a.ctx, rate({ rate: '11' }))).note).toBe('');
    await setRate(a.ctx, rate({ note: 'of a' }));
    expect((await setRate(a.ctx, rate())).note).toBe('of a');
    expect(JSON.stringify(await auditOf(a.t))).not.toMatch(/of b|99/);
    expect(await listRates(b.ctx)).toEqual(before);
    expect(await auditOf(b.t)).toHaveLength(1);
  });

  it('keeps each rate type, pair direction and day apart', async () => {
    const { t, ctx } = await fresh();
    await setRate(ctx, rate());
    await setRate(ctx, rate({ rateType: 'budget' }));
    await setRate(ctx, rate({ base: 'SEK', quote: 'USD', rate: '0.095' }));
    await setRate(ctx, rate({ day: '2099-12-31' }));
    expect(await storedRows(t)).toHaveLength(4);
  });

  it('reads the rate as trimmed text, never a number', async () => {
    const { t, ctx } = await fresh();
    await admin(
      t,
      `insert into tenant.exchange_rates (tenant_id, rate_type, base, quote, day, rate)
       values ($1::uuid, 'spot', 'EUR', 'JPY', '2026-01-05', '1.500000000000'),
              ($1::uuid, 'spot', 'EUR', 'GBP', '2026-01-05', '123456789012.123456789012')`,
      [t.tenantId],
      true,
    );
    const { rates } = await listRates(ctx);
    expect(rates.map((r) => [r.quote, r.rate])).toEqual([
      ['GBP', '123456789012.123456789012'],
      ['JPY', '1.5'],
    ]);
    const big = await setRate(ctx, rate({ rate: '999999999999.000000000001' }));
    expect(big.rate).toBe('999999999999.000000000001');
  });

  it.each<[string, Partial<RateInput>, { path: string; code: string }[]]>([
    ['an unknown base', { base: 'QQQ' }, [{ path: 'base', code: 'unknown_currency' }]],
    ['a lower-case quote', { quote: 'sek' }, [{ path: 'quote', code: 'unknown_currency' }]],
    ['the same currency', { quote: 'USD' }, [{ path: 'quote', code: 'same_currency' }]],
    ['a rate of 0', { rate: '0' }, [{ path: 'rate', code: 'invalid_rate' }]],
    ['a negative rate', { rate: '-1' }, [{ path: 'rate', code: 'invalid_rate' }]],
    ['13 fraction digits', { rate: '1.0000000000001' }, [{ path: 'rate', code: 'invalid_rate' }]],
    ['13 whole digits', { rate: '1000000000000' }, [{ path: 'rate', code: 'invalid_rate' }]],
    ['an exponent', { rate: '1e3' }, [{ path: 'rate', code: 'invalid_rate' }]],
    ['a day that does not exist', { day: '2026-02-30' }, [{ path: 'day', code: 'invalid_day' }]],
    ['a day before 1990', { day: '1989-12-31' }, [{ path: 'day', code: 'invalid_day' }]],
    ['a day after 2100', { day: '2101-01-01' }, [{ path: 'day', code: 'invalid_day' }]],
    ['a malformed day', { day: '2.3.2026' }, [{ path: 'day', code: 'invalid_day' }]],
    [
      'an upper-case rate type',
      { rateType: 'Spot' },
      [{ path: 'rateType', code: 'invalid_rate_type' }],
    ],
    [
      'a long rate type',
      { rateType: `a${'b'.repeat(20)}` },
      [{ path: 'rateType', code: 'invalid_rate_type' }],
    ],
    ['a note of 201 characters', { note: 'n'.repeat(201) }, [{ path: 'note', code: 'too_long' }]],
    ['a note with a NUL', { note: 'a\u0000b' }, [{ path: 'note', code: 'invalid_value' }]],
  ])('refuses %s and writes nothing', async (_name, over, issues) => {
    const { t, ctx } = await fresh();
    expect(await refusal(() => setRate(ctx, rate(over)))).toEqual(issues);
    expect(await storedRows(t)).toEqual([]);
    expect(await auditOf(t)).toEqual([]);
    expect(await eventsOf(t)).toEqual([]);
  });

  it('accepts a note of 200 characters, a future day and a rate type of 20 characters', async () => {
    const { ctx } = await fresh();
    const stored = await setRate(
      ctx,
      rate({ note: 'é'.repeat(200), day: '2100-12-31', rateType: `b${'x'.repeat(19)}` }),
    );
    expect(stored.note).toHaveLength(200);
    expect(stored.day).toBe('2100-12-31');
  });
});

describe('removeRate', () => {
  it('deletes the row of the key with an audit row and an event', async () => {
    const { t, ctx } = await fresh();
    await setRate(ctx, rate({ rateType: 'budget', note: 'plan' }));
    await setRate(ctx, rate());
    const removed = await removeRate(ctx, {
      rateType: 'budget',
      base: 'USD',
      quote: 'SEK',
      day: '2026-03-02',
    });
    expect(removed).toEqual({ rateType: 'budget', base: 'USD', quote: 'SEK', day: '2026-03-02' });
    expect((await storedRows(t)).map((r) => r.rate_type)).toEqual(['spot']);
    const audit = await auditOf(t);
    expect(audit.at(-1)).toEqual({
      action: 'money.rate.remove',
      object_kind: 'exchange_rate',
      object_id: 'budget:USD:SEK:2026-03-02',
      detail: { changes: { rate: ['10.5', null], note: ['plan', null] } },
    });
    expect((await eventsOf(t)).at(-1)).toEqual({
      topic: 'money.rate.removed',
      payload: { rateType: 'budget', base: 'USD', quote: 'SEK', day: '2026-03-02' },
    });
  });

  it('rateType defaults to spot', async () => {
    const { t, ctx } = await fresh();
    await setRate(ctx, rate());
    expect(await removeRate(ctx, { base: 'USD', quote: 'SEK', day: '2026-03-02' })).toMatchObject({
      rateType: 'spot',
    });
    expect(await storedRows(t)).toEqual([]);
  });

  it("is NOT_FOUND for a missing key and for another tenant's key alike; nothing changes", async () => {
    const a = await fresh();
    const b = await fresh();
    await setRate(b.ctx, rate({ rate: '99' }));
    const before = await storedRows(b.t);
    const key = { base: 'USD', quote: 'SEK', day: '2026-03-02' };
    expect(await refusal(() => removeRate(a.ctx, key))).toBe('NOT_FOUND');
    expect(await refusal(() => removeRate(a.ctx, { ...key, day: '2026-03-03' }))).toBe('NOT_FOUND');
    expect(await storedRows(b.t)).toEqual(before);
    expect(await auditOf(a.t)).toEqual([]);
    expect(await eventsOf(a.t)).toEqual([]);
    // A second remove of a removed row is NOT_FOUND too.
    await removeRate(b.ctx, key);
    expect(await refusal(() => removeRate(b.ctx, key))).toBe('NOT_FOUND');
  });

  it('refuses a malformed key with the rules of set', async () => {
    const { ctx } = await fresh();
    expect(
      await refusal(() =>
        removeRate(ctx, { rateType: 'X', base: 'USD', quote: 'USD', day: '2026-02-30' }),
      ),
    ).toEqual([
      { path: 'rateType', code: 'invalid_rate_type' },
      { path: 'quote', code: 'same_currency' },
      { path: 'day', code: 'invalid_day' },
    ]);
  });
});

describe('listRates', () => {
  /** Seven rows over three days, two rate types and three pairs. */
  async function seeded() {
    const f = await fresh();
    const rows: RateInput[] = [
      rate({ day: '2026-01-02', base: 'USD', quote: 'SEK', rate: '10' }),
      rate({ day: '2026-01-02', base: 'EUR', quote: 'SEK', rate: '11' }),
      rate({ day: '2026-01-03', base: 'EUR', quote: 'SEK', rate: '11.1' }),
      rate({ day: '2026-01-03', base: 'EUR', quote: 'NOK', rate: '11.5' }),
      rate({ day: '2026-01-03', base: 'EUR', quote: 'NOK', rate: '12', rateType: 'budget' }),
      rate({ day: '2026-01-04', base: 'USD', quote: 'NOK', rate: '10.2' }),
      rate({ day: '2026-01-04', base: 'EUR', quote: 'USD', rate: '1.1' }),
    ];
    for (const row of rows) await setRate(f.ctx, row);
    return f;
  }
  const keys = (rates: ManualRate[]) =>
    rates.map((r) => `${r.day} ${r.base}${r.quote} ${r.rateType}`);

  it('answers newest day first, then base, quote and rate type', async () => {
    const { ctx } = await seeded();
    const page = await listRates(ctx);
    expect(keys(page.rates)).toEqual([
      '2026-01-04 EURUSD spot',
      '2026-01-04 USDNOK spot',
      '2026-01-03 EURNOK budget',
      '2026-01-03 EURNOK spot',
      '2026-01-03 EURSEK spot',
      '2026-01-02 EURSEK spot',
      '2026-01-02 USDSEK spot',
    ]);
    expect(page.nextCursor).toBeNull();
  });

  it('pages through three pages with no row twice and none left out', async () => {
    const { ctx } = await seeded();
    const all = keys((await listRates(ctx)).rates);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listRates(ctx, { limit: 3, ...(cursor ? { cursor } : {}) });
      pages += 1;
      seen.push(...keys(page.rates));
      cursor = page.nextCursor ?? undefined;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('a cursor never widens the filter of the query it is used with', async () => {
    const { ctx } = await seeded();
    const first = await listRates(ctx, { base: 'EUR', limit: 1 });
    const next = await listRates(ctx, {
      quote: 'SEK',
      cursor: first.nextCursor as string,
    });
    expect(next.rates.every((r) => r.quote === 'SEK')).toBe(true);
    expect(keys(next.rates)).toEqual([
      '2026-01-03 EURSEK spot',
      '2026-01-02 EURSEK spot',
      '2026-01-02 USDSEK spot',
    ]);
  });

  it.each<[string, Parameters<typeof listRates>[1], string[]]>([
    ['rateType', { rateType: 'budget' }, ['2026-01-03 EURNOK budget']],
    ['base', { base: 'USD' }, ['2026-01-04 USDNOK spot', '2026-01-02 USDSEK spot']],
    [
      'quote',
      { quote: 'NOK' },
      ['2026-01-04 USDNOK spot', '2026-01-03 EURNOK budget', '2026-01-03 EURNOK spot'],
    ],
    ['from', { from: '2026-01-04' }, ['2026-01-04 EURUSD spot', '2026-01-04 USDNOK spot']],
    ['to', { to: '2026-01-02' }, ['2026-01-02 EURSEK spot', '2026-01-02 USDSEK spot']],
    [
      'from, to, base and quote together',
      { from: '2026-01-03', to: '2026-01-03', base: 'EUR', quote: 'SEK' },
      ['2026-01-03 EURSEK spot'],
    ],
  ])('filters by %s', async (_name, filter, expected) => {
    const { ctx } = await seeded();
    expect(keys((await listRates(ctx, filter)).rates)).toEqual(expected);
  });

  it('limit is 1 to 200, 50 by default', async () => {
    const { ctx } = await fresh();
    await setRate(ctx, rate());
    for (const limit of [0, 201, 1.5, -1]) {
      expect(await refusal(() => listRates(ctx, { limit }))).toEqual([
        { path: 'limit', code: 'invalid_value' },
      ]);
    }
    expect((await listRates(ctx, { limit: 200 })).rates).toHaveLength(1);
    const { t, ctx: many } = await fresh();
    await admin(
      t,
      `insert into tenant.exchange_rates (tenant_id, rate_type, base, quote, day, rate)
       select $1::uuid, 'spot', 'USD', 'SEK', date '2000-01-01' + n, 10
         from generate_series(1, 60) n`,
      [t.tenantId],
      true,
    );
    const page = await listRates(many);
    expect(page.rates).toHaveLength(50);
    expect(page.nextCursor).not.toBeNull();
    expect((await listRates(many, { cursor: page.nextCursor as string })).rates).toHaveLength(10);
  });

  it('refuses bad filters with their codes', async () => {
    const { ctx } = await fresh();
    expect(
      await refusal(() =>
        listRates(ctx, { rateType: 'A', base: 'QQQ', quote: 'x', from: '2026-02-30', to: '1' }),
      ),
    ).toEqual([
      { path: 'rateType', code: 'invalid_rate_type' },
      { path: 'base', code: 'unknown_currency' },
      { path: 'quote', code: 'unknown_currency' },
      { path: 'from', code: 'invalid_day' },
      { path: 'to', code: 'invalid_day' },
    ]);
  });

  it('refuses a tampered cursor', async () => {
    const { ctx } = await seeded();
    const page = await listRates(ctx, { limit: 2 });
    const good = page.nextCursor as string;
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const tampered = [
      `${good}x`,
      good.slice(0, -2),
      'not a cursor',
      b64(['2026-01-04', 'USD', 'NOK']),
      b64(['2026-01-04', 'USD', 'NOK', 'spot', 'extra']),
      b64(['2026-02-30', 'USD', 'NOK', 'spot']),
      b64(['2026-01-04', "USD' or 1=1 --", 'NOK', 'spot']),
      b64(['2026-01-04', 'USD', 'NOK', 'Spot']),
      b64({ day: '2026-01-04', base: 'USD', quote: 'NOK', rateType: 'spot' }),
      b64(['2026-01-04', 'USD', 'NOK', 'spot', { tenantId: newId() }]),
      'A'.repeat(500),
    ];
    for (const cursor of tampered) {
      expect(await refusal(() => listRates(ctx, { cursor })), cursor).toEqual([
        { path: 'cursor', code: 'invalid_cursor' },
      ]);
    }
    // The control: a cursor of the same form, written by the server, is read.
    const own = encodeRateCursor({
      day: '2026-01-04',
      base: 'USD',
      quote: 'NOK',
      rateType: 'spot',
    });
    expect((await listRates(ctx, { cursor: own })).rates).toHaveLength(5);
  });

  it("never answers another tenant's rate", async () => {
    const a = await fresh();
    const b = await fresh();
    await setRate(b.ctx, rate({ rate: '99' }));
    await setRate(a.ctx, rate({ day: '2026-03-03' }));
    const { rates } = await listRates(a.ctx);
    expect(rates.map((r) => r.rate)).toEqual(['10.5']);
  });
});
