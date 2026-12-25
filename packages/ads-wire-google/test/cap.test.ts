// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { accountCapFor, readAccountBudget, setAccountCap } from '../src/cap.ts';
import type { WireContext, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import {
  CONTEXT,
  currencyWith,
  expectRequest,
  type Fixture,
  fixturesOf,
  responseOf,
} from './fixtures.ts';

type Json = Record<string, unknown>;
type Ids = Parameters<typeof accountCapFor>[0];
interface Amounts {
  moreMinor: number;
  spentMinor: number;
}

const ACCOUNT = '1234567890';
const WITH_BUDGET: Ids = { billingSetupId: '555', accountBudgetId: '999' };
const FIRST: Ids = { billingSetupId: '555', accountBudgetId: null };

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

function followsFixtures(
  name: string,
  effect: 'read' | 'change',
  partsOf: (f: Fixture) => { operation: WireOperation<never, unknown>; input: unknown },
): void {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);

    it('has fixtures of each sort', () => {
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const { operation, input } = partsOf(f);
      expect(operation.effect).toBe(effect);
      const request = operation.build(f.context, input as never);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(ACCOUNT);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input as never, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('setAccountCap', 'change', (f) => ({ operation: setAccountCap, input: f.input }));
followsFixtures('googleAds.accountCapFor', 'change', (f) => {
  const { ids, value } = f.input as { ids: Ids; value: Amounts };
  return { operation: accountCapFor(ids), input: value };
});
followsFixtures('googleAds.readAccountBudget', 'read', (f) => ({
  operation: readAccountBudget,
  input: f.input,
}));

describe('accountCapFor', () => {
  const operationOf = (ids: Ids, amounts: Amounts, currencyDigits = 2) =>
    (
      jsonBody(
        accountCapFor(ids).build({ ...CONTEXT, ...currencyWith(currencyDigits) }, amounts),
      ) as {
        operation: { updateMask?: string; create: Json };
      }
    ).operation;

  it.each([
    [0, 1, '1000000'],
    [2, 1, '10000'],
    [3, 1, '1000'],
    [0, 123_456_789, '123456789000000'],
    [2, 123_456_789, '1234567890000'],
    [3, 123_456_789, '123456789000'],
  ])('with %i digits proposes %i minor units exactly', (digits, minor, micros) => {
    expect(operationOf(FIRST, { moreMinor: minor, spentMinor: 0 }, digits).create).toMatchObject({
      proposedSpendingLimitMicros: micros,
    });
    // The same limit, when most of it is spent already.
    expect(
      operationOf(WITH_BUDGET, { moreMinor: 1, spentMinor: minor - 1 }, digits).create,
    ).toMatchObject({ proposedSpendingLimitMicros: micros });
  });

  it('always sends the limit spent + more, and never one without an amount', () => {
    for (const digits of [0, 2, 3]) {
      for (const moreMinor of [0, 1, 7, 999, 5_000_001]) {
        for (const spentMinor of [0, 1, 13, 1_005, 98_765_432]) {
          if (moreMinor + spentMinor === 0) continue;
          for (const ids of spentMinor === 0 ? [FIRST, WITH_BUDGET] : [WITH_BUDGET]) {
            const { updateMask, create } = operationOf(ids, { moreMinor, spentMinor }, digits);
            const limit = BigInt(create.proposedSpendingLimitMicros as string);
            expect(limit).toBe(BigInt(moreMinor + spentMinor) * 10n ** BigInt(6 - digits));
            expect(create).not.toHaveProperty('proposedSpendingLimitType');
            expect(JSON.stringify(create)).not.toContain('INFINITE');
            expect(updateMask).toBe(ids === FIRST ? undefined : 'proposedSpendingLimitMicros');
          }
        }
      }
    }
  });

  it.each([
    ['nothing at all', { moreMinor: 0, spentMinor: 0 }],
    ['a negative amount more', { moreMinor: -1, spentMinor: 50 }],
    ['a negative amount spent', { moreMinor: 50, spentMinor: -1 }],
    ['a part of a unit', { moreMinor: 0.5, spentMinor: 50 }],
    ['a part of a unit spent', { moreMinor: 50, spentMinor: 0.5 }],
    ['no number', { moreMinor: Number.NaN, spentMinor: 50 }],
    ['no end', { moreMinor: Number.POSITIVE_INFINITY, spentMinor: 0 }],
    ['a text', { moreMinor: '50' as unknown as number, spentMinor: 0 }],
    ['a sum that is not exact', { moreMinor: Number.MAX_SAFE_INTEGER, spentMinor: 1 }],
  ])('refuses %s', (_what, amounts) => {
    expect(() => accountCapFor(WITH_BUDGET).build(CONTEXT, amounts)).toThrow(TypeError);
    expect(accountCapFor(WITH_BUDGET).parse(CONTEXT, amounts, answered({}))).toEqual(
      unreadable(''),
    );
  });

  it('counts a first budget from 0', () => {
    const cap = accountCapFor(FIRST);
    expect(() => cap.build(CONTEXT, { moreMinor: 50, spentMinor: 1 })).toThrow(TypeError);
  });

  it.each([
    ['another account', { billingSetupId: '555', accountBudgetId: '5/../../9/accountBudgets/6' }],
    ['a temporary number', { billingSetupId: '555', accountBudgetId: '-1' }],
    ['an empty budget', { billingSetupId: '555', accountBudgetId: '' }],
    ['no word on the budget', { billingSetupId: '555' } as Ids],
    ['a wrong setup beside a budget', { billingSetupId: 'x', accountBudgetId: '999' }],
    ['a wrong setup', { billingSetupId: '5~6', accountBudgetId: null }],
  ])('refuses ids with %s', (_what, ids) => {
    const cap = accountCapFor(ids);
    expect(() => cap.build(CONTEXT, { moreMinor: 50, spentMinor: 0 })).toThrow(TypeError);
  });

  it('keeps the ids it was given', () => {
    const ids = { ...WITH_BUDGET };
    const cap = accountCapFor(ids);
    ids.accountBudgetId = null;
    expect(cap.build(CONTEXT, { moreMinor: 50, spentMinor: 1 }).body).toContain('"UPDATE"');
  });

  it.each([
    ['an empty answer', {}, ': result is missing'],
    ['a result without a name', { result: {} }, ': resourceName is missing'],
    ...['customers/9876543210/accountBudgetProposals/123', 'customers/1234567890/campaigns/1'].map(
      (resourceName) => [
        resourceName,
        { result: { resourceName } },
        ': resourceName does not name an object of this account',
      ],
    ),
  ] as [string, Json, string][])('does not take %s for a proposal', (_what, body, why) => {
    const answer = accountCapFor(WITH_BUDGET).parse(
      CONTEXT,
      { moreMinor: 50, spentMinor: 1 },
      answered(body),
    );
    expect(answer).toEqual(unreadable(why));
  });
});

describe('readAccountBudget', () => {
  const budget = (more: Json = {}): Json => ({
    id: '999',
    status: 'APPROVED',
    billingSetup: `customers/${ACCOUNT}/billingSetups/555`,
    approvedStartDateTime: '2026-12-01 00:00:00',
    approvedEndTimeType: 'FOREVER',
    approvedSpendingLimitMicros: '150000000',
    adjustedSpendingLimitMicros: '150000000',
    amountServedMicros: '100000000',
    ...more,
  });
  const read = (budgets: Json[], ctx: Partial<WireContext> = {}) =>
    readAccountBudget.parse(
      { ...CONTEXT, ...ctx },
      {},
      answered({
        fieldMask: 'customer.id',
        results: budgets.map((accountBudget) => ({ accountBudget })),
      }),
    );
  const idAt = (now: string, ...budgets: Json[]) => {
    const answer = read(budgets, { now });
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value?.accountBudgetId ?? null;
  };

  // New York is five hours behind UTC in December.
  it('runs from its first to its last second in the zone of the account', () => {
    const one = budget({
      approvedStartDateTime: '2026-12-10 00:00:00',
      approvedEndDateTime: '2026-12-20 23:59:59',
    });
    expect(idAt('2026-12-10T04:59:59Z', one)).toBeNull();
    expect(idAt('2026-12-10T05:00:00Z', one)).toBe('999');
    expect(idAt('2026-12-21T04:59:59.999Z', one)).toBe('999');
    expect(idAt('2026-12-21T05:00:00Z', one)).toBeNull();
  });

  it('takes the later of two budgets in the second they share, in any order', () => {
    const old = budget({ id: '1', approvedEndDateTime: '2026-12-21 00:00:00' });
    const next = budget({ id: '2', approvedStartDateTime: '2026-12-21 00:00:00' });
    for (const budgets of [
      [old, next],
      [next, old],
    ]) {
      expect(idAt('2026-12-21T04:59:59Z', ...budgets)).toBe('1');
      expect(idAt('2026-12-21T05:00:00Z', ...budgets)).toBe('2');
      expect(idAt('2026-12-21T05:00:01Z', ...budgets)).toBe('2');
    }
  });

  it('treats an empty time as none', () => {
    const old = budget({
      approvedStartDateTime: '',
      proposedStartDateTime: '2018-06-01 00:00:00',
      approvedEndDateTime: '',
    });
    expect(idAt(CONTEXT.now, old)).toBe('999');
  });

  it.each([
    [0, '6234000000', '1234000000', 6_234, 1_234],
    [2, '62340000', '12340000', 6_234, 1_234],
    [3, '6234000', '1234000', 6_234, 1_234],
    // The part of a unit is cut off, never rounded up.
    [0, '6234999999', '1234500000', 6_234, 1_234],
    [2, '62349999', '12345000', 6_234, 1_234],
    [3, '6234999', '1234500', 6_234, 1_234],
    // Beyond 2^53 millionths, where a float would be wrong.
    [2, '9007199254740993000', '9007199254729999', 900_719_925_474_099, 900_719_925_472],
  ])('with %i digits reads %s and %s', (currencyDigits, limit, served, limitMinor, spentMinor) => {
    const one = budget({
      approvedSpendingLimitMicros: limit,
      adjustedSpendingLimitMicros: limit,
      amountServedMicros: served,
    });
    expect(read([one], currencyWith(currencyDigits))).toMatchObject({
      value: { limitMinor, spentMinor },
    });
  });

  it('gives a limit from which a new cap leaves what was meant, with and without a credit', () => {
    // Google adds its credit to whatever limit is approved (C14).
    const leftAfter = (approved: number, credit: number, served: number, moreMinor: number) => {
      const answer = read([
        budget({
          approvedSpendingLimitMicros: `${approved * 10_000}`,
          adjustedSpendingLimitMicros: `${(approved + credit) * 10_000}`,
          amountServedMicros: `${served * 10_000}`,
        }),
      ]);
      if (!answer.ok || answer.value?.limitMinor == null) throw new Error('no limit');
      const { limitMinor, spentMinor } = answer.value;
      expect(limitMinor - spentMinor).toBe(approved + credit - served);
      const request = accountCapFor(WITH_BUDGET).build(CONTEXT, { moreMinor, spentMinor });
      const { operation } = jsonBody(request) as { operation: { create: Json } };
      const proposed = Number(operation.create.proposedSpendingLimitMicros) / 10_000;
      return proposed + credit - served;
    };
    expect(leftAfter(15_000, 0, 10_000, 5_000)).toBe(5_000);
    expect(leftAfter(10_000, 1_000, 10_000, 5_000)).toBe(5_000);
    expect(leftAfter(10_000, 1_000, 11_000, 5_000)).toBe(5_000);
    // The limit of C14: a credit above the amount served leaves more, by at most the credit.
    expect(leftAfter(10_000, 2_000, 500, 5_000)).toBe(6_500);
  });

  it('gives no limit only when Google says INFINITE', () => {
    const none = { approvedSpendingLimitMicros: null, adjustedSpendingLimitMicros: null };
    const missing = unreadable(': adjustedSpendingLimitMicros is missing');
    expect(read([budget({ ...none })])).toEqual(missing);
    expect(read([budget({ ...none, adjustedSpendingLimitType: 'UNKNOWN' })])).toEqual(missing);
    // The approved limit was none, but an adjusted one holds.
    const adjusted = budget({
      approvedSpendingLimitMicros: null,
      approvedSpendingLimitType: 'INFINITE',
    });
    expect(read([adjusted])).toMatchObject({ value: { limitMinor: 15_000, spentMinor: 10_000 } });
  });

  it.each([
    [{ approvedSpendingLimitMicros: null }, ': approvedSpendingLimitMicros is missing'],
    [{ adjustedSpendingLimitMicros: '-1' }, ': adjustedSpendingLimitMicros is not an amount'],
    [{ adjustedSpendingLimitMicros: '1e9' }, ': adjustedSpendingLimitMicros is not an amount'],
    [{ amountServedMicros: 0.5 }, ': amountServedMicros is not an amount'],
    [{ approvedStartDateTime: null }, ': approvedStartDateTime is missing'],
    [{ approvedStartDateTime: '2026-12-01' }, ': approvedStartDateTime is not a time'],
    [{ approvedEndDateTime: 'FOREVER' }, ': approvedEndDateTime is not a time'],
    [{ billingSetup: null }, ': billingSetup is missing'],
    [
      { billingSetup: 'customers/9876543210/billingSetups/555' },
      ': billingSetup is not of this account',
    ],
    [{ id: 'x' }, ': id is not an id'],
    [{ pendingProposal: 'yes' }, ': pendingProposal is not an object'],
  ])('is unknown for %j', (more, why) => {
    expect(read([budget(more)])).toEqual(unreadable(why));
  });

  it('says that a proposal waits, and gives the limit that still holds', () => {
    const pendingProposal = { accountBudgetProposal: `customers/${ACCOUNT}/x/1` };
    expect(read([budget({ pendingProposal })])).toMatchObject({
      value: { limitMinor: 15_000, pending: true },
    });
    expect(read([budget({ pendingProposal: {} })])).toMatchObject({ value: { pending: false } });
  });
});
