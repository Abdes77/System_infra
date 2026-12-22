// @vitest-environment node
// Two allowed changes never pass a limit together (Q41.119): whichever of the allowed changes of a list
// work and whichever do not, every account is within its limit, and all of them within the total and the
// funds. What an account then costs is asked of `funds.ts`, not of the guard.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { convertUp } from '../src/convert.ts';
import { accountCosts, fundsNeeded } from '../src/funds.ts';
import {
  count,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardVerdict,
  guardChanges,
  openLedger,
  weigh,
} from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AccountCost } from '../src/spend.ts';
import { guardInput } from './guard-inputs.ts';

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

/** Which of the changes were raising, asked in the way of the guard. */
function raisesOf(input: GuardInput, verdicts: readonly GuardVerdict[]): boolean[] {
  const ledger = openLedger(input);
  return input.changes.map((change, n) => {
    const weighed = weigh(ledger, change);
    if (verdicts[n]?.verdict === 'allowed') count(ledger, weighed);
    return weighed.isRaising;
  });
}

const inTotal = ({ total }: GuardInput, { currency }: GuardAccount, minor: number): number =>
  currency === total.currency
    ? minor
    : (convertUp(minor, currency, total.currency, total.rates[currency]) as number);

describe('no selection of the allowed changes passes a limit', () => {
  it.each([10, 11, 12, 13])('500 lists, seed %i', async (seed) => {
    let raised = 0;
    let several = 0;
    await fc.assert(
      fc.property(guardInput(true), (input) => {
        const verdicts = guardChanges(input);
        const raises = raisesOf(input, verdicts);
        const allowed = verdicts.flatMap(({ verdict }, n) => (verdict === 'allowed' ? [n] : []));
        const raisedIn = allowed.filter((n) => raises[n]);
        const last = raisedIn.at(-1);
        if (last === undefined) return;
        raised += 1;
        if (raisedIn.length > 1) several += 1;

        const accountOf = (n: number) =>
          input.accounts.find(({ id }) => id === input.changes[n]?.accountId) as GuardAccount;
        const totalLimit = input.total.limitMinor as number;
        const received = input.funds?.receivedMinor ?? 0;
        const isFunded = raisedIn.some((n) => accountOf(n).origin === 'managed');
        for (const n of raisedIn) {
          const figures = verdicts[n]?.worstCase;
          const { limitMinor, origin } = accountOf(n);
          expect(figures?.accountMinor).toBeLessThanOrEqual(limitMinor as number);
          expect(figures?.accountNextMinor).toBeLessThanOrEqual(limitMinor as number);
          expect(figures?.totalMinor).toBeLessThanOrEqual(totalLimit);
          expect(figures?.totalNextMinor).toBeLessThanOrEqual(totalLimit);
          if (origin === 'managed') {
            expect(figures?.fundsNeededMinor).toBeLessThanOrEqual(received);
          }
        }

        const end = verdicts[allowed.at(-1) as number]?.worstCase;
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
          let [month, next] = [0, 0];
          for (const account of input.accounts) {
            const cost = costs.get(account.id)?.figures;
            if (!cost) throw new Error('a raise was allowed while an account has no figures');
            month += inTotal(input, account, cost.minor);
            next += inTotal(input, account, cost.nextMinor);
            if (!raisedIn.some((n) => accountOf(n) === account)) continue;
            expect(cost.minor).toBeLessThanOrEqual(account.limitMinor as number);
            expect(cost.nextMinor).toBeLessThanOrEqual(account.limitMinor as number);
          }
          expect(month).toBeLessThanOrEqual(Math.min(totalLimit, end?.totalMinor as number));
          expect(next).toBeLessThanOrEqual(Math.min(totalLimit, end?.totalNextMinor as number));
          // what was spent before counts too: that the days to come are paid is not enough
          const need = fundsNeeded(state, costs);
          if (need === 'none') continue;
          expect(need).toBeLessThanOrEqual(end?.fundsNeededMinor as number);
          if (isFunded) expect(need).toBeLessThanOrEqual(received);
        }
      }),
      { numRuns: 500, seed },
    );
    expect(raised).toBeGreaterThan(150);
    expect(several).toBeGreaterThan(40);
  });
});
