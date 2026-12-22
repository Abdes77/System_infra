// @vitest-environment node
// The total of a calendar month while the accounts stand in two of them (Q41.114, Q41.118, Q41.119):
// the guard against `reference/total.ts`. What must stay as it was is in `months-same.test.ts`, that no month
// ends over the total in `months-guard.test.ts` and `months-watch.test.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type {
  GuardAccount,
  GuardInput,
  GuardItem,
  GuardReason,
  GuardVerdict,
} from '../src/guard.ts';
import { deepFreeze, shuffled } from './guard-inputs.ts';
import {
  applied,
  costsWith,
  FAR_ZONES,
  now as is,
  monthEndInput,
  NEAR_ZONES,
  old,
  openLedger,
  weigh,
  worstCase,
} from './month-inputs.ts';
import { referenceTotals, totalsOf } from './reference/total.ts';

const { guardChanges } = is;
const seeds = fc.integer({ min: 1, max: 1 << 30 });

/** Reasons of the rules before rule 6; with them no money was looked at. */
const EARLIER: ReadonlySet<GuardReason> = new Set([
  'stopped',
  'not_ours',
  'edit_rate',
  'not_lowering',
]);

/** What an item alone can still cost this month, beyond what was read on settled days; null: unknown. */
function openThisMonth(input: GuardInput, account: GuardAccount, item: GuardItem): number | null {
  const now = Date.parse(input.now);
  const spend = account.spend.filter((row) => row.itemId === item.id);
  // a connected one, because only the range up to the end day needs an end day
  const alone = { ...account, origin: 'connected' as const, items: [item], spend };
  const cost = worstCase({ ...input, accounts: [alone], inFlight: [] })[account.id];
  if (!cost) return null;
  const wait = CAPABILITIES[account.platform].spend.settleHours * 3_600_000;
  const month = localDayAt(now, account.timeZone).slice(0, 7);
  const settled = spend.filter(
    ({ day }) => day.startsWith(month) && dayStart(addDays(day, 1), account.timeZone) + wait <= now,
  );
  return cost.minor - settled.reduce((sum, { minor }) => sum + minor, 0);
}

/** With the change counted, applied or not, its item can cost something this month (Q41.118). */
function canCost(input: GuardInput): boolean {
  const [change] = input.changes as [GuardInput['changes'][0]];
  return [input, applied(input, change)].some(({ accounts }) => {
    const account = accounts.find(({ id }) => id === change.accountId) as GuardAccount;
    const { action } = change;
    const item = account.items.find((one) => 'objectId' in action && one.id === action.objectId);
    const open = item && openThisMonth(input, account, item);
    return open === null || (open !== undefined && open > 0);
  });
}

describe('guardChanges at a month end', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'has the totals and the caps of the reference: 260 inputs, seed %i',
    async (seed) => {
      const seen = { held: 0, free: 0, known: 0, later: 0, total: 0, next: 0, one: 0, calm: 0 };
      await fc.assert(
        fc.property(
          monthEndInput(seed % 2 === 0 ? FAR_ZONES : NEAR_ZONES),
          seeds,
          (input, order) => {
            const [change] = input.changes as [GuardInput['changes'][0]];
            const { accountId } = change;
            const [verdict] = guardChanges(deepFreeze(input)) as [GuardVerdict];
            const { reasons, worstCase: figures } = verdict;

            const costs = costsWith(input, change);
            const reference = referenceTotals(input, costs);
            const { month, next } = totalsOf(reference, accountId);
            const months = new Set(reference.monthOf.values());
            const isOne = months.size === 1;
            const isOlder = !isOne && reference.monthOf.get(accountId) === [...months].sort()[0];
            // both totals, and no figures where one is not known
            if (figures === null) {
              expect(costs[accountId] === null || month === null || next === null).toBe(true);
            } else {
              expect([figures.totalMinor, figures.totalNextMinor]).toEqual([month, next]);
            }
            if (isOne) {
              seen.one += 1;
              expect(old.guardChanges(input)).toStrictEqual([verdict]);
            } else expect(guardChanges(shuffled(input, order))).toStrictEqual([verdict]);

            const { isRaising } = weigh(openLedger(input), change);
            const isOurs = !reasons.includes('not_ours');
            if (!isRaising && isOurs) {
              expect([verdict.verdict, reasons]).toEqual(['allowed', []]);
              if (isOlder) seen.calm += 1;
            }
            if (!isRaising || reasons.some((reason) => EARLIER.has(reason))) return;
            const limit = input.total.limitMinor;
            const isOver = (minor: number | null) =>
              minor !== null && limit !== null && minor > limit;
            const isLeft = isOlder && reference.isLeft;
            const isHeld = isLeft && limit !== null && canCost(input);
            const caps = reasons.filter((one) => one === 'total_cap' || one === 'next_total_cap');
            const want: GuardReason[] = [];
            if (isHeld || isOver(month)) want.push('total_cap');
            if (isOver(next)) want.push('next_total_cap');
            expect(caps).toEqual(want);
            if (isHeld) seen.held += 1;
            else if (isLeft && limit !== null) seen.free += 1;
            else if (isOlder) seen.known += 1;
            else if (!isOne) seen.later += 1;
            if (isOver(month)) seen.total += 1;
            if (isOver(next)) seen.next += 1;
          },
        ),
        { numRuns: 260, seed },
      );
      expect(Object.entries(seen).filter(([, n]) => n < 2)).toEqual([]);
    },
  );
});
