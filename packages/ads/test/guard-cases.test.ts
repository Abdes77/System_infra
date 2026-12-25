// @vitest-environment node
// What can be checked of the fixed cases of the guard and the watchdog before either exists: that they
// are well formed, and that the figures in their answers are those of `test/reference/spend.ts`, next month
// with the dearest month of `test/reference/total.ts`, where one change or none is counted (Q41.119). TADKS12 and TADKS13 run the cases themselves.
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import { type Change, changeKey } from '../src/change.ts';
import { convertUp } from '../src/convert.ts';
import type { GuardAccount, GuardInput, GuardItem, GuardReason, WorstCase } from '../src/guard.ts';
import { type Cost, referenceItemAfter, referenceWorstCase } from './reference/spend.ts';
import { judgedCosts, referenceTotals, totalsOf } from './reference/total.ts';
import { guardCases, watchCases } from './run/guard.ts';
import type { SpendInput } from './run/spend.ts';

type Costs = Record<string, Cost | null>;

// ---------- the figures of an input ----------

const sum = (list: (number | null)[]): number | null =>
  list.reduce((a, b) => (a === null || b === null ? null : a + b), 0);

const converted = (
  input: SpendInput,
  account: GuardAccount,
  minor: number | undefined,
): number | null => {
  const { currency, rates } = input.total;
  if (minor === undefined) return null;
  if (minor === 0 || account.currency === currency) return minor;
  return convertUp(minor, account.currency, currency, rates[account.currency]);
};

/** What was read since `from` on settled days (Q41.111, 1). */
function settled(input: SpendInput, account: GuardAccount): number {
  const { figuresReadAt, from, timeZone, platform } = account;
  if (figuresReadAt === null) return 0;
  const readAt = Math.min(Date.parse(figuresReadAt), Date.parse(input.now));
  const wait = CAPABILITIES[platform].spend.settleHours * 3_600_000;
  return account.spend
    .filter((s) => s.day >= from && dayStart(addDays(s.day, 1), timeZone) + wait <= readAt)
    .reduce((all, s) => all + s.minor, 0);
}

/** Q41.114 and Q41.119: null when one of the figures cannot be computed. */
function figures(input: SpendInput, costs: Costs, accountId: string): WorstCase | null {
  const own = costs[accountId];
  const totals = totalsOf(referenceTotals(input, costs), accountId);
  const { month: totalMinor, next: totalNextMinor } = totals;
  const managed = input.accounts.filter((a) => a.origin === 'managed');
  const fundsNeededMinor = sum(
    managed.map((a) => {
      const open = costs[a.id]?.untilEndMinor;
      if (open === undefined || a.currency !== input.funds?.currency) return null;
      return a.spentBeforeMinor + settled(input, a) + open;
    }),
  );
  if (!own || totalMinor === null || totalNextMinor === null || fundsNeededMinor === null) {
    return null;
  }
  return {
    accountMinor: own.minor,
    accountNextMinor: own.nextMinor,
    totalMinor,
    totalNextMinor,
    fundsNeededMinor: managed.length === 0 ? null : fundsNeededMinor,
  };
}

// ---------- one change, applied and not applied ----------

/** A change that starts the platform's allowance anew (Q41.119: a second one counts as in flight). */
const startsAnew = ({ action, platform }: Change): boolean =>
  action.kind === 'set_budget' || (action.kind === 'set_end_day' && platform === 'google');

/** With the change applied, at the platform `way` minutes after it was judged. */
function withChange(input: SpendInput, change: Change, way: number): SpendInput {
  const { action, accountId } = change;
  const sent = { ...input, inFlight: [...input.inFlight, change] };
  if (action.kind === 'create_campaign') return sent;
  if (!('objectId' in action)) return input;
  // Without a `now` there is no day on which a change could be applied, and no figure (Q41.116).
  if (Number.isNaN(Date.parse(input.now))) return input;
  // Started by its plan key: the item is the create in flight.
  if (action.objectId === null) return sent;
  const second = input.inFlight.some(
    (c) =>
      c.accountId === accountId &&
      'objectId' in c.action &&
      c.action.objectId === action.objectId &&
      startsAnew(c),
  );
  if (second && startsAnew(change)) return sent;
  const applied = (account: GuardAccount) => (item: GuardItem) =>
    item.id === action.objectId
      ? referenceItemAfter(item, action, {
          sentAt: input.now,
          confirmedAt: new Date(Date.parse(input.now) + way * 60_000).toISOString(),
          platform: account.platform,
          timeZone: account.timeZone,
        })
      : item;
  return {
    ...input,
    accounts: input.accounts.map((a) =>
      a.id === accountId ? { ...a, items: a.items.map(applied(a)) } : a,
    ),
  };
}

/** One change touches one item, so the higher sum per range is the sum of the higher costs. */
function higher(a: Costs, b: Costs): Costs {
  const both = (x: Cost | null | undefined, y: Cost | null | undefined): Cost | null =>
    x && y
      ? {
          minor: Math.max(x.minor, y.minor),
          nextMinor: Math.max(x.nextMinor, y.nextMinor),
          untilEndMinor: Math.max(x.untilEndMinor, y.untilEndMinor),
        }
      : null;
  return Object.fromEntries(Object.keys(a).map((id) => [id, both(a[id], b[id])]));
}

/** The verdicts of a case before which nothing in the list was allowed: only the change counts. */
function judgedAlone(
  { changes, approved: _, ...input }: GuardInput,
  expected: { verdict: string }[],
) {
  const first = expected.findIndex((v) => v.verdict === 'allowed');
  return changes
    .slice(0, first === -1 ? changes.length : first + 1)
    .map((change, at) => ({ at, change, input }));
}

const alone = guardCases.flatMap(({ name, input, expected }) =>
  judgedAlone(input, expected).map((one) => ({ ...one, name, verdict: expected[one.at] })),
);

describe('the cases of the guard', () => {
  it('have names of their own', () => {
    expect(new Set(guardCases.map((c) => c.name)).size).toBe(guardCases.length);
  });

  it.each(guardCases.map((c) => [c.name, c] as const))('%s: well formed', (_name, one) => {
    const { input, expected } = one;
    expect(expected.map((v) => v.key)).toStrictEqual(input.changes.map((c) => c.key));
    for (const c of [...input.changes, ...input.inFlight]) {
      expect(c.key).toBe(changeKey(c.accountId, c.basis, c.action));
      const account = input.accounts.find((a) => a.id === c.accountId);
      if (account) expect(c.platform).toBe(account.platform);
    }
    for (const key of input.approved) expect(input.changes.map((c) => c.key)).toContain(key);
    for (const { verdict, reasons } of expected) {
      const only: Partial<Record<typeof verdict, GuardReason[]>> = {
        allowed: [],
        needs_approval: ['mode_approve'],
        suggested: ['suggest_only'],
      };
      if (verdict !== 'refused') expect(reasons).toStrictEqual(only[verdict]);
      else {
        expect(reasons.length).toBeGreaterThan(0);
        expect(reasons).not.toContain('mode_approve');
        expect(reasons).not.toContain('suggest_only');
      }
    }
  });

  it.each(alone.map((o) => [`${o.name}, change ${o.at + 1}`, o] as const))(
    '%s: the figures are the reference',
    (_name, { input, change, verdict }) => {
      // both looks of Q41.119: the platform has it at once, or after 60 minutes
      const costs = [0, 60]
        .map((way) => judgedCosts(withChange(input, change, way), referenceWorstCase))
        .reduce(higher, judgedCosts(input, referenceWorstCase));
      expect(verdict?.worstCase).toStrictEqual(figures(input, costs, change.accountId));
    },
  );

  it('give the caps and the funds exactly where a figure is over', () => {
    let seen = 0;
    for (const { input, expected } of guardCases) {
      for (const [at, { verdict, reasons, worstCase }] of expected.entries()) {
        const account = input.accounts.find((a) => a.id === input.changes[at]?.accountId);
        // Money is looked at in rule 6 only: a refusal for another rule says nothing of it.
        const money = reasons.filter((r) => /cap$|^funds$/.test(r));
        if (verdict !== 'refused' || money.length === 0 || !account || !worstCase) continue;
        seen++;
        const over = (minor: number | null, limit: number | null | undefined) =>
          minor !== null && limit !== null && limit !== undefined && minor > limit;
        const { limitMinor } = account;
        const want: [GuardReason, boolean][] = [
          ['month_cap', over(worstCase.accountMinor, limitMinor)],
          ['next_month_cap', over(worstCase.accountNextMinor, limitMinor)],
          ['total_cap', over(worstCase.totalMinor, input.total.limitMinor)],
          ['next_total_cap', over(worstCase.totalNextMinor, input.total.limitMinor)],
          [
            'funds',
            account.origin === 'managed' &&
              over(worstCase.fundsNeededMinor, input.funds?.receivedMinor),
          ],
        ];
        expect(money).toStrictEqual(want.filter(([, is]) => is).map(([reason]) => reason));
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe('the cases of the watchdog', () => {
  it('have names of their own', () => {
    expect(new Set(watchCases.map((c) => c.name)).size).toBe(watchCases.length);
  });

  it.each(watchCases.map((c) => [c.name, c] as const))('%s: well formed', (_name, one) => {
    const { input, expected } = one;
    expect(expected.map((v) => v.accountId)).toStrictEqual(input.accounts.map((a) => a.id).sort());
    for (const c of input.inFlight) expect(c.key).toBe(changeKey(c.accountId, c.basis, c.action));
    const costs = referenceWorstCase(input);
    for (const v of expected) {
      expect(v.cause === null).toBe(v.verdict !== 'pause');
      if (v.verdict !== 'ok') expect(v.nextCheckMinutes).toBe(15);
      const account = input.accounts.find((a) => a.id === v.accountId) as GuardAccount;
      if (v.cause !== 'blind') {
        const month = localDayAt(Date.parse(input.now), account.timeZone).slice(0, 7);
        const known = account.spend.filter((s) => s.day.startsWith(month));
        expect(v.knownMinor).toBe(known.reduce((all, s) => all + s.minor, 0));
      }
      if (v.verdict !== 'ok') continue;
      // `ok` only when the worst case of this month and the funds needed fit.
      expect(v.nextCheckMinutes).toBeGreaterThan(15);
      expect(costs[v.accountId]?.minor).toBeLessThanOrEqual(account.limitMinor ?? 0);
      const total = sum(input.accounts.map((a) => converted(input, a, costs[a.id]?.minor)));
      expect(total ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(input.total.limitMinor ?? 0);
      if (account.origin !== 'managed') continue;
      const need = figures(input, costs, v.accountId)?.fundsNeededMinor;
      expect(need ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(input.funds?.receivedMinor ?? 0);
    }
  });
});
