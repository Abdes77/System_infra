// Generated inputs around the turn of a month, on both sides of every midnight of their accounts, and the
// package as it adds the totals without looking at the calendar month (as it did before TADKS13A).
import * as fc from 'fast-check';
import { vi } from 'vitest';
import { addDays, dayStart, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import type { Change } from '../src/change.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import { changeIn, changeOf, item } from './guard-inputs.ts';
import { type Figures, judgedCosts, referenceTotals } from './reference/total.ts';
import { iso, PLATFORMS } from './spend-items.ts';

// ---------- the package with both sums ----------

let isOld = false;
let isTurned = false;
/** The minutes on the way that the watchdog counts for a pause. */
let way = 60;

/** What `funds.ts` answers, noted when it is not `usual`; the old sum always takes `usual`. */
const noted =
  <Given extends unknown[], Answer>(ask: (...given: Given) => Answer, usual: Answer) =>
  (...given: Given): Answer => {
    if (isOld) return usual;
    const answer = ask(...given);
    if (answer !== usual) isTurned = true;
    return answer;
  };

// The package is loaded once for both sums, because a second one takes its time to load and to get quick.
// So a test that takes something of this file takes the guard, the watchdog and the funds from here too.
vi.doMock('../src/funds.ts', async (original) => {
  const funds = await original<typeof import('../src/funds.ts')>();
  return {
    ...funds,
    monthTurn: noted(funds.monthTurn, null),
    beginsOverADayAfter: noted(funds.beginsOverADayAfter, false),
  };
});
vi.doMock('../src/spend.ts', async (original) => ({
  ...(await original<typeof import('../src/spend.ts')>()),
  get WAY_MINUTES() {
    return way;
  },
}));
const { guardChanges, openLedger, weigh } = await import('../src/guard.ts');
const { watchSpend } = await import('../src/watch.ts');
const { worstCase } = await import('../src/funds.ts');
vi.doUnmock('../src/funds.ts');
vi.doUnmock('../src/spend.ts');

export { openLedger, weigh, worstCase };

const asked =
  <Input, Answer>(ask: (input: Input) => Answer, old: boolean) =>
  (input: Input): Answer => {
    isOld = old;
    isTurned = false;
    try {
      return ask(input);
    } finally {
      isOld = false;
    }
  };

const withoutWay =
  <Input, Answer>(ask: (input: Input) => Answer) =>
  (input: Input): Answer => {
    way = 0;
    try {
      return ask(input);
    } finally {
      way = 60;
    }
  };

/** The guard and the watchdog as they are. */
export const now = {
  guardChanges: asked(guardChanges, false),
  watchSpend: asked(watchSpend, false),
};
/** Every account in its own present month: no month is seen to turn, and no account to be left behind. */
export const old = {
  guardChanges: asked(guardChanges, true),
  watchSpend: asked(watchSpend, true),
};
/**
 * That old watchdog with 0 minutes on the way for a pause (Q41.123): the 60 minutes cover clocks 25 hours apart,
 * so with them no month end is found that needs the days to its end.
 */
export const watchBefore = withoutWay(old.watchSpend);

// ---------- generated inputs ----------

const MINUTE = 60_000;
/** The ends of December, January, February and April. */
const FIRST_DAYS = ['2027-01-01', '2027-02-01', '2027-03-01', '2027-05-01'];

const AMSTERDAM = 'Europe/Amsterdam';
const NEW_YORK = 'America/New_York';
/** Clocks up to 24 hours apart; Kiritimati and Honolulu are exactly that. */
export const NEAR_ZONES = [
  [AMSTERDAM, NEW_YORK],
  ['Asia/Tokyo', AMSTERDAM, NEW_YORK],
  ['Pacific/Kiritimati', 'Pacific/Honolulu', 'UTC'],
  [AMSTERDAM, NEW_YORK, 'Asia/Kolkata', 'America/Los_Angeles'],
];
export const FAR_ZONES = [
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago', AMSTERDAM],
  ['Pacific/Kiritimati', AMSTERDAM, NEW_YORK, 'Pacific/Pago_Pago'],
];

/** Made once: every input asks for two to four of them. */
const accountParts = fc.record({
  platform: fc.constantFrom(...PLATFORMS),
  origin: fc.constantFrom('managed' as const, 'connected' as const, 'connected' as const),
  currency: fc.constantFrom('USD', 'USD', 'EUR'),
  back: fc.constantFrom(0, 0, 4),
  before: fc.constantFrom(0, 50_000),
  // `new`: it spent nothing up to now; `idle`: its campaigns are paused and did not run lately
  kind: fc.constantFrom('usual', 'usual', 'usual', 'new', 'new', 'closed', 'idle', 'idle'),
});

function accountAt(id: string, timeZone: string, at: number): fc.Arbitrary<GuardAccount> {
  const today = localDayAt(at, timeZone);
  const first = firstDay(monthOf(today));
  return accountParts.chain(({ back, before, kind, ...rest }) => {
    const from = addDays(first, -back);
    return fc
      .tuple(item('c', today, from, at), item('d', today, from, at), fc.boolean())
      .map(([c, d, isOne]) => {
        const made = isOne ? [c] : [c, d];
        const items = made.map((one) => {
          if (kind === 'idle')
            return { ...one.item, status: 'paused' as const, days: [], since: null };
          if (kind !== 'new') return one.item;
          return { ...one.item, days: one.item.days.filter(({ day }) => day >= first) };
        });
        const isSpent = kind === 'usual' || kind === 'closed';
        return {
          ...rest,
          // the funds are in dollars
          currency: rest.origin === 'managed' ? 'USD' : rest.currency,
          id,
          timeZone,
          mode: 'automatic' as const,
          stopped: false,
          limitMinor: 100_000_000,
          figuresReadAt: iso(at),
          from,
          spend: isSpent ? made.flatMap((one) => one.spend) : [],
          spentBeforeMinor: kind === 'new' ? 0 : before,
          // what it spent stays when nothing is listed any more
          items: kind === 'closed' ? [] : items,
        };
      });
  });
}

type SpendInput = Omit<GuardInput, 'changes' | 'approved'>;

/** One change of an item, applied, in both looks of Q41.119: at the platform at once and after 60 minutes. */
export const applied = <Input extends SpendInput>(input: Input, change: Change): Input[] =>
  [0, 60].map((minutes) => appliedAfter(input, change, minutes));

function appliedAfter<Input extends SpendInput>(
  input: Input,
  change: Change,
  minutes: number,
): Input {
  const { action, accountId } = change;
  if (!('objectId' in action)) return input;
  const accounts = input.accounts.map((account) => {
    if (account.id !== accountId) return account;
    const { platform, timeZone } = account;
    const confirmedAt = iso(Date.parse(input.now) + minutes * MINUTE);
    const at = { sentAt: input.now, confirmedAt, platform, timeZone };
    const items = account.items.map((one: GuardItem) =>
      one.id === action.objectId ? itemAfter(one, action, at) : one,
    );
    return { ...account, items };
  });
  return { ...input, accounts };
}

/** The last answer of `costsWith`: the generator asks for the limit, the test for the same input after it. */
let latest: { accounts: GuardInput['accounts']; action: Change['action']; costs: Figures } | null =
  null;

/**
 * What each account can cost with the change counted: applied or not, the higher, next month as the dearest for
 * what runs on (Q41.119). The limits have
 * no part in it.
 */
export function costsWith(input: SpendInput, change: Change): Figures {
  if (latest?.accounts === input.accounts && latest.action === change.action) return latest.costs;
  const costs = [input, ...applied(input, change)]
    .map((one): Figures => judgedCosts(one, worstCase))
    .reduce((before, after) =>
      Object.fromEntries(
        Object.entries(before).map(([id, was]) => {
          const is = after[id];
          if (!was || !is) return [id, null];
          const minor = Math.max(was.minor, is.minor);
          return [id, { minor, nextMinor: Math.max(was.nextMinor, is.nextMinor) }];
        }),
      ),
    );
  latest = { accounts: input.accounts, action: change.action, costs };
  return costs;
}

/** A higher budget for a campaign, one that did not run lately where there is one. */
function raiseIn({ id, platform, items }: GuardAccount): Change {
  const one =
    items.find(({ status, days }) => status === 'paused' && days.length === 0) ?? items[0];
  const { id: objectId, dailyMinor } = one as GuardItem;
  const fromMinor = dailyMinor ?? 6000;
  const action = { kind: 'set_budget', objectId, fromMinor, toMinor: fromMinor + 1000 } as const;
  return changeOf(id, action, { platform });
}

/**
 * One change of a listed item, with a total near one of the sums it is compared with. `isLimited` false: for a
 * test that sets a limit of its own, the same inputs without the work for that one.
 */
export function monthEndInput(
  zones: readonly (readonly string[])[],
  isLimited = true,
): fc.Arbitrary<GuardInput> {
  return fc
    .record({
      zones: fc.constantFrom(...zones),
      first: fc.constantFrom(...FIRST_DAYS),
      midnight: fc.nat({ max: 3 }),
      after: fc.constantFrom(-180 * MINUTE, -40 * MINUTE, -1, 0, 20 * MINUTE, 150 * MINUTE),
    })
    .chain(({ zones: chosen, first, midnight, after }) => {
      const at = dayStart(first, chosen[midnight % chosen.length] as string) + after;
      return fc.tuple(
        fc.constant(iso(at)),
        fc.tuple(...chosen.map((zone, n) => accountAt(`a${n}`, zone, at))),
      );
    })
    .filter(([, accounts]) => accounts.some(({ items }) => items.length > 0))
    .chain(([now, accounts]) => {
      const open = accounts.filter(({ items }) => items.length > 0);
      return fc.record({
        now: fc.constant(now),
        accounts: fc.constant(accounts),
        change: fc.oneof(
          {
            weight: 4,
            arbitrary: changeIn(open, now).filter(
              ({ action }) => 'objectId' in action && action.objectId !== null,
            ),
          },
          { weight: 1, arbitrary: fc.constantFrom(...open).map(raiseIn) },
        ),
        rates: fc.constantFrom<Record<string, string>[]>(...Array(9).fill({ EUR: '1.1234' }), {}),
        near: fc.nat({ max: 2 }),
        above: fc.constantFrom<(number | null)[]>(-1, -1, 0, 0, 5000, 50_000, 10_000_000, null),
      });
    })
    .map(({ now, accounts, change, rates, near, above }) => {
      const input: GuardInput = {
        now,
        stopped: false,
        total: { limitMinor: null, currency: 'USD', rates },
        funds: { receivedMinor: 1_000_000_000, currency: 'USD' },
        accounts,
        inFlight: [],
        changes: [{ ...change, key: 'k' }],
        approved: [],
      };
      if (!isLimited) return input;
      const { totals } = referenceTotals(input, costsWith(input, change));
      const known = [...totals.values()].filter((minor) => minor !== null);
      const limitMinor = above && Math.max(0, (known[near % known.length] ?? 100_000) + above);
      return {
        ...input,
        total: { ...input.total, limitMinor: above === null ? null : limitMinor },
      };
    });
}

// ---------- stories ----------

/**
 * A story told with both sums. Up to the first answer that `isSame` tells apart it is one story, so till then
 * the old sum is asked for the same input, and only where the new one came to a point at which the old one
 * goes another way: else both run the same code on the same data. `isOther`: the old one can answer otherwise
 * at every point.
 */
export function toldTwice<Input, Answer, Told>(
  now: (input: Input) => Answer,
  old: (input: Input) => Answer,
  isSame: (a: Answer, b: Answer) => boolean,
  tell: (ask: (input: Input) => Answer) => Told,
  isOther = false,
): { now: Told; old: Told } {
  const before: Answer[] = [];
  let isOne = true;
  const told = tell((input) => {
    const answer = now(input);
    if (isOne) {
      const was = isTurned || isOther ? old(input) : answer;
      before.push(was);
      isOne = isSame(was, answer);
    }
    return answer;
  });
  let n = 0;
  const toldBefore = tell((input) => {
    const known = before[n];
    n += 1;
    return known ?? old(input);
  });
  return { now: told, old: toldBefore };
}

/** Numbers from 0 to below 1 that look like chance and are the same for the same seed (mulberry32). */
export function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
