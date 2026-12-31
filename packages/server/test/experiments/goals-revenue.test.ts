// The revenue goals (step TAB2S06a) against the database: the window stories with their rows and
// rates stored, the two shown goals at their limits, one call for 500 units, and each goal checked by
// `checkTest`.
//
// erp_test is shared and lasts across runs. The rows are stored with ids of this run alone and
// removed afterwards. Rates have no tenant column: the stored days of a story lie between 2025-06-01
// and 2026-06-30, a band no other test stores (fx-rates.test.ts takes days near today), and this file
// empties it around every story.
import { randomUUID } from 'node:crypto';
import { type DbRole, type PlatformApi, platformApi, type Row } from '@erp/db';
import { createTestTenant, withConn } from '@erp/db/testing';
import { checkTest, type DueUnit, type Goal } from '@erp/experiments';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  measurePaid,
  measureRevenue,
  measureSignedUp,
  paidGoal,
  revenueGoal,
  signedUpGoal,
} from '../../src/experiments/index.ts';
import { clearReferenceRateCache } from '../../src/money/rates.ts';
import type { OwnedRow, WindowStory } from '../billing/revenue-stories/shapes.ts';
import { WINDOW_STORIES } from '../billing/revenue-stories/windows.ts';

const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator'): Promise<Row[]> =>
  withConn(role, 'platform', (c) => c.query(text, params));
const admin = () => platformApi('admin');

const RUN = randomUUID().slice(0, 8);
const HOUR = 3_600_000;
const later = (time: string, ms: number) => new Date(Date.parse(time) + ms).toISOString();

const emptyRates = () =>
  sql(`delete from platform.fx_rates where day between '2025-06-01' and '2026-06-30'`);
const storedUsers: string[] = [];

beforeAll(emptyRates);
afterAll(async () => {
  await emptyRates();
  await sql('delete from platform.revenue_entries where source_id like $1', [`%_${RUN}_%`]);
  await sql('delete from platform.signups where user_id = any($1::uuid[])', [storedUsers]);
});

let stored = 0;
/** Writes rows as they would lie in the table; every call has source ids of its own. */
async function store(rows: readonly Partial<OwnedRow>[]): Promise<void> {
  const call = ++stored;
  const full = rows.map((row, i) => ({
    source: row.source ?? 'invoice',
    source_id: `${row.sourceId ?? 'in'}_${RUN}_${call}`,
    line: row.line ?? `il_${i}`,
    tenant_id: row.tenantId ?? null,
    user_id: row.userId ?? null,
    signed_up_at: row.signedUpAt ?? null,
    amount_minor: row.amountMinor ?? 4900,
    currency: row.currency ?? 'EUR',
    paid_at: row.paidAt,
    period_from: row.periodFrom ?? row.paidAt,
    period_to: row.periodTo ?? later(row.paidAt as string, 30 * 24 * HOUR),
  }));
  storedUsers.push(...rows.flatMap((row) => row.userId ?? []));
  await sql(
    `insert into platform.revenue_entries
       (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
        paid_at, period_from, period_to)
     select r.source, r.source_id, r.line, r.tenant_id, r.user_id, r.signed_up_at, r.amount_minor,
            r.currency, r.paid_at, r.period_from, r.period_to
       from jsonb_to_recordset($1::text::jsonb) as r(source text, source_id text, line text,
            tenant_id uuid, user_id uuid, signed_up_at timestamptz, amount_minor bigint,
            currency text, paid_at timestamptz, period_from timestamptz, period_to timestamptz)`,
    [JSON.stringify(full)],
  );
}

async function storeRates(rates: WindowStory['rates']): Promise<void> {
  await emptyRates();
  clearReferenceRateCache();
  for (const [day, of] of Object.entries(rates)) {
    for (const [currency, rate] of Object.entries(of)) {
      await sql(
        `insert into platform.fx_rates (provider, day, base, currency, rate)
         values ('ecb', $1::date, 'EUR', $2, $3::numeric)`,
        [day, currency, rate],
      );
    }
  }
}

const due = (unit: string, seenAt: string, userId: string | null = null): DueUnit => ({
  unit,
  seenAt,
  userId,
  version: 'a',
});

const winner = (afterHours: number, currency = 'EUR'): Goal => ({
  ...revenueGoal({
    days: 60,
    longestTrialDays: 0,
    currency,
    baseline: 1000,
    capMinor: 10_000,
    uncutCapMinor: 40_000,
    uncutBaseline: 1100,
  }),
  afterHours,
});

/** The story with ids of its own, stored; answers the value of its unit. */
async function valueOfStory(id: string): Promise<{ got: unknown; want: number | null }> {
  const story = WINDOW_STORIES.find((s) => s.id === id) as WindowStory;
  const ids = new Map<string, string>();
  const own = (old: string): string => {
    const known = ids.get(old) ?? randomUUID();
    ids.set(old, known);
    return known;
  };
  const unit = story.unit.unit.startsWith('user:')
    ? `user:${own(story.unit.unit.slice('user:'.length))}`
    : own(story.unit.unit);
  await storeRates(story.rates);
  await store(
    story.rows.map((row) => ({
      ...row,
      tenantId: row.tenantId === null ? null : own(row.tenantId),
      userId: row.userId === null ? null : own(row.userId),
    })),
  );
  const values = await measureRevenue(admin(), winner(story.afterHours, story.currency), [
    due(unit, story.unit.seenAt),
  ]);
  return { got: values.get(unit), want: story.value };
}

describe('the window stories with their rows and rates in the database', () => {
  it.each(WINDOW_STORIES)('$id: $title', async ({ id }) => {
    const { got, want } = await valueOfStory(id);
    expect(got).toBe(want);
  });

  it('counts 60 of 365 days of a year', async () => {
    expect((await valueOfStory('WS02')).got).toBe(5916);
  });
  it('a refund leaves 0', async () => {
    expect((await valueOfStory('WS12')).got).toBe(0);
  });
  it('a value with no rate is null', async () => {
    expect((await valueOfStory('WS10')).got).toBeNull();
    expect((await valueOfStory('WS11')).got).toBeNull();
  });
});

const SEEN = '2026-03-02T10:00:00.000Z';
const period = { periodFrom: SEEN, periodTo: later(SEEN, 30 * 24 * HOUR) };

describe('whose money counts', () => {
  it('a company the person had before does not count, a deleted company still does', async () => {
    const [userId, before, gone] = [randomUUID(), randomUUID(), null];
    const paidAt = later(SEEN, 2 * HOUR);
    await store([
      { userId, tenantId: before, signedUpAt: later(SEEN, -1000), paidAt, ...period },
      { userId, tenantId: gone, signedUpAt: SEEN, amountMinor: 3000, paidAt, ...period },
    ]);
    const unit = due(`user:${userId}`, SEEN);
    expect(await measureRevenue(admin(), winner(1440), [unit])).toEqual(
      new Map([[unit.unit, 3000]]),
    );
    expect((await measurePaid(admin(), paidGoal(1440, 0.1), [unit])).get(unit.unit)).toBe(1);
  });

  it('takes the unit from its name, not from its userId, and leaves other units out', async () => {
    const [userId, other] = [randomUUID(), randomUUID()];
    await store([{ userId, signedUpAt: SEEN, paidAt: later(SEEN, HOUR), ...period }]);
    const units = [
      due(`user:${other}`, SEEN, userId),
      due('visitor:abc', SEEN, userId),
      due(`user:${userId.toUpperCase()}`, SEEN),
      due('user:abc', SEEN),
    ];
    for (const measure of [measureRevenue, measurePaid, measureSignedUp]) {
      expect(await measure(admin(), winner(1440), units)).toEqual(new Map([[`user:${other}`, 0]]));
    }
  });

  it('answers for 500 units with one call of revenue_of and asks each rate once', async () => {
    await storeRates({ '2026-03-02': { USD: '1.25' } });
    const users = Array.from({ length: 500 }, () => randomUUID());
    await store(
      users.slice(0, 3).map((userId) => ({
        userId,
        signedUpAt: SEEN,
        currency: 'USD',
        amountMinor: 5000,
        paidAt: later(SEEN, HOUR),
        ...period,
      })),
    );
    let reads = 0;
    let rateReads = 0;
    const api = admin();
    const counted: PlatformApi = {
      ...api,
      revenue_of: (u, t) => {
        reads++;
        return api.revenue_of(u, t);
      },
      fx_rates_on: (provider, day) => {
        rateReads++;
        return api.fx_rates_on(provider, day);
      },
    };
    const units = users.map((id) => due(`user:${id}`, SEEN));
    const values = await measureRevenue(counted, winner(1440), units);
    expect(reads).toBe(1);
    expect(rateReads).toBe(1);
    expect(values.size).toBe(500);
    expect(units.slice(0, 4).map((u) => values.get(u.unit))).toEqual([4000, 4000, 4000, 0]);

    // One unit more than a call takes: a second call, no row counted twice.
    reads = 0;
    const more = [...units, due(`user:${randomUUID()}`, SEEN)];
    expect((await measureRevenue(counted, winner(1440), more)).size).toBe(501);
    expect(reads).toBe(2);
  });

  it('three companies of one person: one older, one refunded, one in dollars at the rates it needs', async () => {
    await storeRates({ '2026-03-05': { USD: '1.25' } });
    const userId = randomUUID();
    const [older, refunded, dollars] = [randomUUID(), randomUUID(), randomUUID()];
    const at = (days: number) => later(SEEN, days * 24 * HOUR);
    const back = { userId, tenantId: refunded, signedUpAt: at(1), paidAt: at(2) };
    const usd = { userId, tenantId: dollars, signedUpAt: at(1), currency: 'USD' };
    await store([
      { userId, tenantId: older, signedUpAt: at(-1), currency: 'USD', paidAt: at(4) },
      back,
      { ...back, source: 'refund', sourceId: 're', amountMinor: -4900 },
      { ...usd, amountMinor: 5000, paidAt: at(3) },
      // Begins after the goal's last day: counts 0, so its rate is not asked for.
      { ...usd, amountMinor: 5000, paidAt: at(70) },
    ]);
    const asked: string[] = [];
    const api = admin();
    const counted: PlatformApi = {
      ...api,
      fx_rates_on: (provider, day) => {
        asked.push(day);
        return api.fx_rates_on(provider, day);
      },
    };
    const unit = `user:${userId}`;
    expect(await measureRevenue(counted, winner(1440), [due(unit, SEEN)])).toEqual(
      new Map([[unit, 4000]]),
    );
    expect(asked).toEqual(['2026-03-05']);
  });

  it('lets the refusal of a process of another role through', async () => {
    const unit = due(`user:${randomUUID()}`, SEEN);
    for (const measure of [measureRevenue, measurePaid, measureSignedUp]) {
      await expect(measure(platformApi('client'), winner(1440), [unit])).rejects.toMatchObject({
        code: '42501',
      });
    }
  });
});

describe('the shown goals at their limits', () => {
  const END = later(SEEN, 7 * 24 * HOUR);
  const AT: readonly (readonly [string, string, number])[] = [
    ['one second before seenAt', later(SEEN, -1000), 0],
    ['at seenAt', SEEN, 1],
    ['the last second of day 7', later(END, -1000), 1],
    ['at the end of day 7', END, 1],
    ['one second after day 7', later(END, 1000), 0],
  ];

  it.each(AT)('signed_up, a workspace made %s', async (_name, at, want) => {
    const userId = randomUUID();
    await store([{ userId, signedUpAt: at, paidAt: later(SEEN, 60 * 24 * HOUR) }]);
    const unit = due(`user:${userId}`, SEEN);
    expect(await measureSignedUp(admin(), signedUpGoal(0.1), [unit])).toEqual(
      new Map([[unit.unit, want]]),
    );
  });

  it.each(AT)('paid, an entry paid %s', async (_name, at, want) => {
    const tenantId = randomUUID();
    await store([{ tenantId, paidAt: at }]);
    expect(await measurePaid(admin(), paidGoal(168, 0.1), [due(tenantId, SEEN)])).toEqual(
      new Map([[tenantId, want]]),
    );
  });

  it('paid counts no refund', async () => {
    const tenantId = randomUUID();
    await store([{ source: 'refund', tenantId, amountMinor: -100, paidAt: later(SEEN, HOUR) }]);
    expect(
      (await measurePaid(admin(), paidGoal(168, 0.1), [due(tenantId, SEEN)])).get(tenantId),
    ).toBe(0);
  });

  it('signed_up counts a workspace that never paid, and a company is always one', async () => {
    const { tenantId } = await createTestTenant();
    const userId = randomUUID();
    storedUsers.push(userId);
    await sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at)
       values ($1::uuid, 'g@example.test', $2::uuid, 'Goals', $3, 'testing', 1, 'provisioned',
               $4::uuid, $5::timestamptz)`,
      [randomUUID(), userId, `goal-${randomUUID()}`, tenantId, later(SEEN, HOUR)],
    );
    const company = randomUUID();
    expect(
      await measureSignedUp(admin(), signedUpGoal(0.1), [
        due(`user:${userId}`, SEEN),
        due(company, SEEN),
      ]),
    ).toEqual(
      new Map([
        [`user:${userId}`, 1],
        [company, 1],
      ]),
    );
  });
});

describe('the goals', () => {
  it('pass checkTest', () => {
    const revenue = revenueGoal({
      days: 60,
      longestTrialDays: 14,
      currency: 'EUR',
      baseline: 1200,
      capMinor: 9000,
      uncutCapMinor: 20_000,
      uncutBaseline: 1300,
    });
    expect(revenue).toMatchObject({ key: 'revenue_60d', afterHours: 1776, role: 'winner' });
    expect(signedUpGoal(0.2)).toMatchObject({ key: 'signed_up', afterHours: 168, role: 'shown' });
    expect(paidGoal(revenue.afterHours, 0.05)).toMatchObject({ key: 'paid', afterHours: 1776 });
    expect(
      checkTest({
        kind: 'price',
        subject: 'pro',
        name: 'price',
        versions: [
          { ref: 'a', content: null },
          { ref: 'b', content: null },
        ],
        shares: { a: 5000, b: 5000 },
        goals: [revenue, signedUpGoal(0.2), paidGoal(revenue.afterHours, 0.05)],
        minDays: 7,
        maxDays: 90,
      }),
    ).toEqual([]);
  });
});
