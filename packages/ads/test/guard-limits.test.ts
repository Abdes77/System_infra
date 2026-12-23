// @vitest-environment node
// Two allowed changes never pass a limit together (Q41.119): whichever of the allowed changes of a list
// work and whichever do not, every account is within its limit, and all of them within the total and the
// funds. What an account then costs is asked of `funds.ts`, not of the guard, and what all of them cost in a
// calendar month of `reference/total.ts`.
// And broken data (Q41.116): `guardChanges` never throws, answers the same bytes in any order, holds no pause back
// and lets no start pass.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { accountCosts, fundsNeeded } from '../src/funds.ts';
import {
  count,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardVerdict,
  guardChanges,
  type Ledger,
  openLedger,
  type Weighed,
  weigh,
} from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AccountCost } from '../src/spend.ts';
import { broken, deepFreeze, guardInput, shuffled } from './guard-inputs.ts';
import { type ReferenceTotals, referenceTotals, totalsOf } from './reference/total.ts';
import { expectEqual, expectSame } from './same.ts';

/** The input as it is after the changes, each applied with `itemAfter`; a create makes a paused item. */
function applied(input: GuardInput, changes: GuardInput['changes']): GuardInput {
  const accounts = input.accounts.map((account) => {
    const { id: accountId, platform, timeZone } = account;
    const items = new Map(account.items.map((item) => [item.id, item]));
    for (const { action, accountId: of } of changes) {
      if (of !== accountId) continue;
      if (action.kind === 'create_campaign') {
        const id = `${accountId}/${action.planKey}`;
        const made: GuardItem = {
          id,
          ours: true,
          status: 'paused',
          dailyMinor: action.campaign.dailyMinor,
          lifetimeLeftMinor: null,
          endDay: action.endDay,
          days: [],
          since: null,
          edits: [],
        };
        if (!items.has(id)) items.set(id, made);
      } else if ('objectId' in action) {
        const planKey = action.kind === 'set_status' ? action.planKey : null;
        const id = action.objectId ?? `${accountId}/${planKey}`;
        const item = items.get(id);
        const at = { sentAt: input.now, confirmedAt: input.now, platform, timeZone };
        if (item !== undefined) items.set(id, itemAfter(item, action, at));
      }
    }
    return { ...account, items: [...items.values()] };
  });
  return { ...input, accounts };
}

/** What each change does, asked in the way of the guard, and all that is counted at the end. */
function weighAll(
  input: GuardInput,
  verdicts: readonly GuardVerdict[],
): { weighed: Weighed[]; ledger: Ledger } {
  const ledger = openLedger(input);
  const weighed = input.changes.map((change, n) => {
    const one = weigh(ledger, change);
    if (verdicts[n]?.verdict === 'allowed') count(ledger, one);
    return one;
  });
  return { weighed, ledger };
}

/** The total of every calendar month. */
function totalsIn(input: GuardInput, costs: ReadonlyMap<string, AccountCost>): ReferenceTotals {
  return referenceTotals(
    input,
    Object.fromEntries([...costs].map(([id, { figures }]) => [id, figures])),
  );
}

describe('no selection of the allowed changes passes a limit', () => {
  it.each([10, 11, 12, 13])('500 lists, seed %i', async (seed) => {
    let raised = 0;
    let several = 0;
    await fc.assert(
      fc.property(guardInput(true), (input) => {
        const verdicts = guardChanges(input);
        const { weighed, ledger } = weighAll(input, verdicts);
        const allowed = verdicts.flatMap(({ verdict }, n) => (verdict === 'allowed' ? [n] : []));
        const raisedIn = allowed.filter((n) => weighed[n]?.isRaising);
        const last = raisedIn.at(-1);
        if (last === undefined) return;
        raised += 1;
        if (raisedIn.length > 1) several += 1;

        const owners = input.changes.map(({ accountId }) =>
          input.accounts.find(({ id }) => id === accountId),
        );
        const accountOf = (n: number) => owners[n] as GuardAccount;
        const totalLimit = input.total.limitMinor as number;
        const received = input.funds?.receivedMinor ?? 0;
        const isFunded = raisedIn.some((n) => accountOf(n).origin === 'managed');
        for (const n of raisedIn) {
          const figures = verdicts[n]?.worstCase;
          const { id, limitMinor, origin } = accountOf(n);
          if (figures === null) {
            // the month others have left has no total: the raise costs nothing in it, and the next one fits
            const { month, next } = totalsOf(totalsIn(input, weighed[n]?.costs ?? new Map()), id);
            expectSame(month, null);
            expectSame(weighed[n]?.step?.figures.ranges.this?.open, 0n);
            expect(next ?? Number.NaN).toBeLessThanOrEqual(totalLimit);
            continue;
          }
          const limits: [is: number | null | undefined, most: number | null][] = [
            [figures?.accountMinor, limitMinor],
            [figures?.accountNextMinor, limitMinor],
            [figures?.totalMinor, totalLimit],
            [figures?.totalNextMinor, totalLimit],
          ];
          if (origin === 'managed') limits.push([figures?.fundsNeededMinor, received]);
          const isWithin = ([is, most]: (typeof limits)[0]) =>
            typeof is === 'number' && typeof most === 'number' && is <= most;
          const over = limits.filter((one) => !isWithin(one));
          if (over.length > 0) expect(over).toEqual([]);
        }

        const end = totalsIn(input, ledger.costs);
        const endNeed = fundsNeeded(input, ledger.costs);
        const lastOf = allowed.at(-1) as number;
        const shown = verdicts[lastOf]?.worstCase;
        if (shown) {
          const { month, next } = totalsOf(end, accountOf(lastOf).id);
          expectEqual([shown.totalMinor, shown.totalNextMinor], [month, next]);
          expectSame(shown.fundsNeededMinor ?? 'none', endNeed);
        }
        const raisedIds = new Set(raisedIn.map((n) => accountOf(n).id));
        // nothing is in flight, so an account costs the same in every selection of the changes of others
        const known = new Map<string, { account: GuardAccount; cost: AccountCost }>();
        const partOf = (account: GuardAccount, chosen: readonly number[]) => {
          const own = chosen.filter((n) => accountOf(n) === account);
          const key = `${account.id} ${own}`;
          const before = known.get(key);
          if (before !== undefined) return before;
          const changes = own.map((n) => input.changes[n] as GuardInput['changes'][number]);
          const alone = applied({ ...input, accounts: [account] }, changes);
          const cost = accountCosts(alone).get(account.id) as AccountCost;
          const part = { account: alone.accounts[0] as GuardAccount, cost };
          known.set(key, part);
          return part;
        };
        for (let set = 0; set < 2 ** allowed.length; set += 1) {
          const chosen = allowed.filter((_, i) => set & (1 << i));
          const parts = input.accounts.map((account) => partOf(account, chosen));
          const state = { ...input, accounts: parts.map(({ account }) => account) };
          const costs = new Map(parts.map(({ account, cost }) => [account.id, cost]));
          // told in one `expect`, asked only when there is something: there are up to 128 selections
          const wrong: unknown[] = [];
          for (const account of input.accounts) {
            const cost = costs.get(account.id)?.figures;
            if (!cost) throw new Error('a raise was allowed while an account has no figures');
            if (!raisedIds.has(account.id)) continue;
            const isWithin = Math.max(cost.minor, cost.nextMinor) <= (account.limitMinor as number);
            if (!isWithin) wrong.push([account.id, cost, account.limitMinor]);
          }
          // no calendar month costs more than with all of them, and none in which one was raised passes the limit
          const totals = totalsIn(state, costs);
          const higher = [...end.totals].filter(([month, minor]) => {
            const is = totals.totals.get(month) ?? null;
            return is === null || minor === null ? is !== minor : is > minor;
          });
          wrong.push(...higher);
          for (const id of raisedIds) {
            const { month, next } = totalsOf(totals, id);
            const isWithin = next !== null && Math.max(month ?? 0, next) <= totalLimit;
            if (!isWithin) wrong.push([id, month, next]);
          }
          // what was spent before counts too: that the days to come are paid is not enough
          const need = fundsNeeded(state, costs);
          if (need !== 'none') {
            const most = isFunded ? Math.min(endNeed as number, received) : (endNeed as number);
            if (!((need as number) <= most)) wrong.push([need, endNeed, received]);
          }
          if (wrong.length > 0) expect(wrong).toEqual([]);
        }
      }),
      { numRuns: 500, seed },
    );
    expect(raised).toBeGreaterThan(150);
    expect(several).toBeGreaterThan(40);
  });
});

// ---------- broken data ----------

const textOf = (input: GuardInput): string => JSON.stringify(guardChanges(input));

const seeds = fc.integer({ min: 1, max: 1 << 30 });

describe('broken values', () => {
  it.each([5, 6, 7, 8])(
    'never throw and give the same bytes in any order: 500 inputs, seed %i',
    async (seed) => {
      await fc.assert(
        fc.property(guardInput(), seeds, seeds, (input, pick, which) => {
          const bad = deepFreeze(broken(input, pick, which));
          const text = textOf(bad);
          const verdicts = JSON.parse(text) as GuardVerdict[];
          expectEqual(
            verdicts.map(({ key }) => key),
            bad.changes.map(({ key }) => key),
          );
          expectSame(textOf(shuffled(bad, pick)), text);
        }),
        { numRuns: 500, seed },
      );
    },
  );

  it('of every account hold back no pause of an item of ours, and let no start pass', async () => {
    const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
      () => ({ timeZone: 'nowhere' }),
      () => ({ from: 'no day' }),
      () => ({ figuresReadAt: 'never' }),
      () => ({ limitMinor: Number.NaN }),
      () => ({ spentBeforeMinor: -1 }),
      ({ items }) => ({ items: [...items, ...items] }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, edits: ['x'] })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
      () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
    ];
    let seen = 0;
    await fc.assert(
      fc.property(guardInput(), fc.nat(breaks.length - 1), (input, n) => {
        const accounts = input.accounts.map((account) => ({
          ...account,
          mode: 'automatic' as const,
          ...breaks[n]?.(account),
        }));
        const start = { kind: 'set_status', planKey: null, status: 'active' } as const;
        const pauses = accounts.flatMap((account) =>
          account.items
            .filter(({ ours }) => ours)
            .flatMap(({ id }) =>
              (['active', 'paused'] as const).map((status) => ({
                key: status,
                accountId: account.id,
                platform: account.platform,
                action: { ...start, objectId: id, status },
                basis: { kind: 'policy', policyKey: 'k', policyVersion: 1, day: 'd' } as const,
                reason: { code: 'test', figures: {} },
              })),
            ),
        );
        for (const { key, verdict } of guardChanges({ ...input, accounts, changes: pauses })) {
          const wanted = key === 'paused' ? 'allowed' : 'refused';
          if (verdict !== wanted) expect(verdict).toBe(wanted);
          seen += 1;
        }
      }),
      { numRuns: 300, seed: 9 },
    );
    expect(seen).toBeGreaterThan(1000);
  });
});
