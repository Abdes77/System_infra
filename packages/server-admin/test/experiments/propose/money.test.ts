// The money of the questions (TAB4S02b): what is reserved, what the true cost is and when it is not
// known, the month, the tenants' half, and the settings. Each case has a month of its own, from 2001 on.
import { authDb, type SqlRunner } from '@erp/db';
import type { Scope } from '@erp/experiments';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  costInBooks,
  monthIsUsed,
  monthOf,
  monthUse,
  RESERVED_MICRO_USD,
  type Room,
  reserve,
  roomFor,
  type Spent,
  settle,
} from '../../../src/experiments/propose/money.ts';
import { readAiSettings, saveAiSettings } from '../../../src/experiments/propose/settings.ts';
import { holdAiSettings } from './ai-settings-lock.ts';

const db = authDb('admin');
const DOLLAR = 1_000_000;
const KIND = 'tab4_money.platform';
const TENANT_KIND = 'tab4_money.tenant';

let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdAiSettings();
}, 600_000);
afterAll(() => release?.());

let months = 0;
let now = new Date(0);
beforeEach(async () => {
  now = new Date(Date.UTC(2001, months, 10, 12));
  months += 1;
  await set({ on: true, monthMostMicroUsd: 50 * DOLLAR });
});

const set = async (next: { on: boolean; monthMostMicroUsd: number }) =>
  db.transaction(async (tx) => {
    const { rev } = await readAiSettings(tx);
    return saveAiSettings(tx, { ...next, rev });
  });
const book = (kind: string, scope: Scope = 'platform', at = now) =>
  db.transaction((tx) => reserve(tx, kind, scope, at));
/** What a kind of the scope has cost already in the month of `now`. */
const spend = (scope: Scope, cost: number) =>
  db.query(
    `insert into platform.experiment_ai_use (month, kind, scope, cost_micro_usd)
     values ($1, $2, $3, $4::bigint)`,
    [monthOf(now), `tab4_money.before.${scope}`, scope, cost],
  );
const usage = (over: Partial<NonNullable<Spent['usage']>> = {}) => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  ...over,
});

describe('the true cost', () => {
  const some = usage({ input: 1_000, output: 100, cacheRead: 200, cacheWrite: 100 });
  // 700 x 4 + 200 x 0.2 + 100 x 5 + 100 x 20.
  const known = 5_340;
  it.each<[string, Omit<Spent, 'requests'>, number]>([
    ['of a model with a price', { model: 'claude-opus-5-5', usage: some }, known],
    [
      'of a part of a millionth, rounded up',
      { model: 'claude-haiku-5-5', usage: usage({ input: 1 }) },
      1,
    ],
    ['of a model without a price: the dollar', { model: 'unheard-of', usage: some }, DOLLAR],
    ['of more than one model: the dollar', { model: null, usage: some }, DOLLAR],
    ['without a usage: the dollar', { model: 'claude-opus-5-5', usage: null }, DOLLAR],
    [
      'of a usage that is no count: the dollar',
      { model: 'claude-opus-5-5', usage: usage({ input: Number.NaN }) },
      DOLLAR,
    ],
    [
      'of a usage that contradicts itself: the dollar',
      { model: 'claude-opus-5-5', usage: usage({ input: 1, cacheRead: 1_000 }) },
      DOLLAR,
    ],
    [
      'of a usage that contradicts itself and would still cost something: the dollar',
      { model: 'claude-opus-5-5', usage: usage({ input: 1, output: 1_000, cacheWrite: 1_000 }) },
      DOLLAR,
    ],
    ['of zeros', { model: 'claude-opus-5-5', usage: usage() }, 0],
    ['of zeros on a model without a price', { model: 'unheard-of', usage: usage() }, 0],
    ['of zeros without a model', { model: null, usage: usage() }, 0],
  ])('%s', async (_what, spent, cost) => {
    expect(await book(KIND)).toBe('ok');
    expect(await monthUse(now)).toMatchObject({ costMicroUsd: DOLLAR });
    await db.transaction((tx) => settle(tx, KIND, monthOf(now), { ...spent, requests: 1 }));
    expect(costInBooks({ ...spent, requests: 1 })).toBe(cost);
    const use = await monthUse(now);
    expect(use.costMicroUsd).toBe(cost);
    const tokens = spent.usage && Number.isFinite(spent.usage.input) ? spent.usage : usage();
    expect(use.kinds).toEqual([
      {
        kind: KIND,
        scope: 'platform',
        calls: 1,
        inputTokens: tokens.input,
        outputTokens: tokens.output,
        costMicroUsd: cost,
      },
    ]);
  });

  it('is not booked where nothing was reserved', async () => {
    const spent = { model: null, requests: 0, usage: usage() };
    await expect(
      db.transaction((tx) => settle(tx, KIND, monthOf(now), spent)),
    ).rejects.toMatchObject({ code: 'not_reserved' });
    expect((await monthUse(now)).kinds).toEqual([]);
  });
});

describe('the month', () => {
  it('changes at 00:00 UTC, and an answer after midnight belongs to the month it was reserved in', async () => {
    const before = new Date('1999-01-31T23:59:59.999Z');
    const after = new Date('1999-02-01T00:00:00.000Z');
    expect([monthOf(before), monthOf(after)]).toEqual(['1999-01', '1999-02']);
    await set({ on: true, monthMostMicroUsd: DOLLAR });
    expect(await book(KIND, 'platform', before)).toBe('ok');
    expect(await book(KIND, 'platform', before)).toBe('amount_used');
    // The new month has its whole amount, and nothing of the old one's answer.
    expect(await roomFor('platform', after)).toBe('ok');
    await db.transaction((tx) =>
      settle(tx, KIND, '1999-01', {
        model: 'claude-opus-5-5',
        requests: 1,
        usage: usage({ output: 50 }),
      }),
    );
    expect((await monthUse(before)).costMicroUsd).toBe(1_000);
    expect((await monthUse(after)).costMicroUsd).toBe(0);
  });

  it('is used exactly when the platform has no room for one more dollar', async () => {
    await spend('platform', 49 * DOLLAR);
    expect(await monthIsUsed(now)).toBe(false);
    await db.query(
      `update platform.experiment_ai_use set cost_micro_usd = cost_micro_usd + 1 where month = $1`,
      [monthOf(now)],
    );
    expect(await monthIsUsed(now)).toBe(true);
    expect(await book(KIND)).toBe('amount_used');
    // Switched off is another answer than used.
    await set({ on: false, monthMostMicroUsd: 50 * DOLLAR });
    expect(await monthIsUsed(now)).toBe(false);
  });

  it('counts the calls and the cost of each kind, and the part of the tenants', async () => {
    for (const _ of [1, 2]) expect(await book(KIND)).toBe('ok');
    expect(await book(TENANT_KIND, 'tenant')).toBe('ok');
    const use = await monthUse(now);
    expect(use).toMatchObject({
      month: monthOf(now),
      costMicroUsd: 3 * DOLLAR,
      tenantsMicroUsd: DOLLAR,
    });
    expect(use.kinds.map((k) => [k.kind, k.scope, k.calls])).toEqual([
      [KIND, 'platform', 2],
      [TENANT_KIND, 'tenant', 1],
    ]);
  });
});

describe('whether there is room', () => {
  const CASES: [
    string,
    { on?: boolean; most: number; platform: number; tenant: number },
    Room,
    Room,
  ][] = [
    ['nothing spent', { most: 50, platform: 0, tenant: 0 }, 'ok', 'ok'],
    ['switched off', { on: false, most: 50, platform: 0, tenant: 0 }, 'off', 'off'],
    ['an amount of 0', { most: 0, platform: 0, tenant: 0 }, 'amount_used', 'amount_used'],
    ['off, with an amount of 0', { on: false, most: 0, platform: 0, tenant: 0 }, 'off', 'off'],
    ['the last dollar', { most: 50, platform: 49, tenant: 0 }, 'ok', 'ok'],
    [
      'less than a dollar left',
      { most: 50, platform: 49.5, tenant: 0 },
      'amount_used',
      'amount_used',
    ],
    ['the last dollar of the tenants', { most: 50, platform: 0, tenant: 24 }, 'ok', 'ok'],
    [
      'the tenants at their half',
      { most: 50, platform: 0, tenant: 24.000001 },
      'ok',
      'amount_used',
    ],
    [
      'half of an odd amount',
      { most: 3.000001, platform: 0, tenant: 0.500001 },
      'ok',
      'amount_used',
    ],
    ['one dollar for the month', { most: 1, platform: 0, tenant: 0 }, 'ok', 'amount_used'],
  ];
  it.each(CASES)(
    '%s: `roomFor` answers what `reserve` does',
    async (_what, given, platform, tenant) => {
      const micro = (dollars: number) => Math.round(dollars * DOLLAR);
      await set({ on: given.on ?? true, monthMostMicroUsd: micro(given.most) });
      await spend('platform', micro(given.platform));
      await spend('tenant', micro(given.tenant));
      const before = await monthUse(now);
      for (const [scope, want] of [
        ['platform', platform],
        ['tenant', tenant],
      ] as const) {
        expect(await roomFor(scope, now)).toBe(want);
        expect(await monthUse(now)).toEqual(before);
        // Reserved, looked at and undone, so that the next scope finds the same month.
        const undo = new Error('undo');
        let answer: Room | undefined;
        await expect(
          db.transaction(async (tx: SqlRunner) => {
            answer = await reserve(tx, `tab4_money.${scope}`, scope, now);
            const [sum] = await tx.query<{ cost: number }>(
              `select sum(cost_micro_usd)::float8 as cost from platform.experiment_ai_use
              where month = $1`,
              [monthOf(now)],
            );
            const added = answer === 'ok' ? RESERVED_MICRO_USD : 0;
            expect(sum?.cost).toBe(before.costMicroUsd + added);
            throw undo;
          }),
        ).rejects.toBe(undo);
        expect(answer).toBe(want);
      }
    },
  );
});

describe('questions at once', () => {
  it.each<[string, Scope, number]>([
    ['the month', 'platform', 3 * DOLLAR],
    ["the tenants' half of the month", 'tenant', 6 * DOLLAR],
  ])(
    'TAB4 attack 12: of 20 reservations at once exactly 3 fit into %s',
    async (_what, scope, most) => {
      await set({ on: true, monthMostMicroUsd: most });
      // Of five kinds, so that they do not wait for each other at one row of the use.
      const answers = await Promise.all(
        Array.from({ length: 20 }, (_, i) => book(`tab4_money.at_once.${i % 5}`, scope)),
      );
      expect(answers.filter((a) => a === 'ok')).toHaveLength(3);
      expect(answers.filter((a) => a === 'amount_used')).toHaveLength(17);
      const use = await monthUse(now);
      expect(use.costMicroUsd).toBe(3 * DOLLAR);
      expect(use.kinds.reduce((sum, k) => sum + k.calls, 0)).toBe(3);
    },
  );
});

describe('the settings', () => {
  it('are saved by whoever saw the newest ones', async () => {
    const seen = await readAiSettings(db);
    const saved = await db.transaction((tx) =>
      saveAiSettings(tx, { rev: seen.rev, on: false, monthMostMicroUsd: 7 }),
    );
    expect(saved).toEqual({ rev: seen.rev + 1, on: false, monthMostMicroUsd: 7 });
    await expect(
      db.transaction((tx) => saveAiSettings(tx, { ...seen, on: true })),
    ).rejects.toMatchObject({ name: 'ExperimentError', code: 'changed_since' });
    expect(await readAiSettings(db)).toEqual(saved);
  });

  it('refuse an amount out of range', async () => {
    const seen = await readAiSettings(db);
    for (const monthMostMicroUsd of [-1, 10_000 * DOLLAR + 1, 0.5]) {
      await expect(
        db.transaction((tx) => saveAiSettings(tx, { ...seen, monthMostMicroUsd })),
      ).rejects.toMatchObject({ name: 'ExperimentError', code: 'invalid' });
    }
    expect(await readAiSettings(db)).toEqual(seen);
  });
});
