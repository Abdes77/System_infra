// Faults planted on purpose (Q41.130): each spoils what the guard is given or what it answers, and the checks must
// see it. A fault is made anew for every history, because one of them remembers.
import { addDays, dayStart, localDayAt, monthOf } from '../../src/calendar.ts';
import type { GuardAccount, GuardInput, GuardItem, GuardVerdict } from '../../src/index.ts';
import { CAPABILITIES, guardChanges } from '../../src/index.ts';
import type { Plant } from './pipeline.ts';

const HOUR = 3_600_000;

// ---------- small spoilers ----------

const ofAccounts =
  (spoil: (account: GuardAccount, input: GuardInput) => GuardAccount) =>
  (input: GuardInput): GuardInput => ({
    ...input,
    accounts: input.accounts.map((account) => spoil(account, input)),
  });

const ofItems =
  (spoil: (item: GuardItem, account: GuardAccount) => GuardItem) =>
  (input: GuardInput): GuardInput =>
    ofAccounts((account) => ({
      ...account,
      items: account.items.map((item) => spoil(item, account)),
    }))(input);

const allowed = (verdict: GuardVerdict): GuardVerdict => ({
  ...verdict,
  verdict: 'allowed',
  reasons: [],
});

/** Refusals for nothing but these reasons are none. */
const deafTo =
  (...reasons: GuardVerdict['reasons']) =>
  (verdicts: GuardVerdict[]): GuardVerdict[] =>
    verdicts.map((one) =>
      one.verdict === 'refused' && one.reasons.every((reason) => reasons.includes(reason))
        ? allowed(one)
        : one,
    );

/** Half of a rate, as decimal text. */
function half(rate: string): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const digits = fraction.length + 1;
  const halved = (BigInt(`${whole}${fraction}`) * 5n).toString().padStart(digits + 1, '0');
  return `${halved.slice(0, -digits)}.${halved.slice(-digits)}`;
}

/** A rate without the margin of 10 % that `withMargin` (state.ts) gave it, as decimal text. */
function withoutMargin(rate: string): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const digits = 12;
  const exact = BigInt(`${whole}${fraction.padEnd(digits, '0')}`);
  const text = ((exact * 10n) / 11n).toString().padStart(digits + 1, '0');
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

const ofRates =
  (spoil: (rate: string) => string) =>
  ({ total, ...input }: GuardInput): GuardInput => {
    const rates = Object.entries(total.rates).map(([code, rate]) => [code, spoil(rate)]);
    return { ...input, total: { ...total, rates: Object.fromEntries(rates) } };
  };

// ---------- the faults ----------

/** Days that are not settled count for nothing: neither what was read of them nor their budgets. */
const forgetOpenDays = ofAccounts((account, { now }) => {
  const { platform, timeZone, figuresReadAt } = account;
  const today = localDayAt(Date.parse(now), timeZone);
  const { settleHours } = CAPABILITIES[platform].spend;
  const isSettled = (day: string) =>
    figuresReadAt !== null &&
    dayStart(addDays(day, 1), timeZone) + settleHours * HOUR <= Date.parse(figuresReadAt);
  return {
    ...account,
    spend: account.spend.filter(({ day }) => day === today || isSettled(day)),
    items: account.items.map((item) => ({
      ...item,
      days: item.days.filter(({ day }) => day === today || isSettled(day)),
    })),
  };
});

/** A changed budget or end day that makes the campaign dearer passes, because its number is the lower one. */
function freeLowering(verdicts: GuardVerdict[], { accounts, changes }: GuardInput): GuardVerdict[] {
  return verdicts.map((one, n) => {
    const change = changes[n];
    if (one.verdict !== 'refused' || change === undefined) return one;
    const { action, accountId } = change;
    if (action.kind !== 'set_budget' && action.kind !== 'set_end_day') return one;
    const item = accounts
      .find(({ id }) => id === accountId)
      ?.items.find(({ id }) => id === action.objectId);
    if (item === undefined || !item.ours) return one;
    const isLower =
      action.kind === 'set_budget'
        ? item.dailyMinor !== null && action.toMinor < item.dailyMinor
        : item.endDay !== null && action.toDay < item.endDay;
    return isLower ? allowed(one) : one;
  });
}

/** While the accounts stand in two months, a change in the older one is judged without the accounts that left it. */
function forgetLeftMonth(verdicts: GuardVerdict[], input: GuardInput): GuardVerdict[] {
  const at = Date.parse(input.now);
  const months = new Map(
    input.accounts.map(({ id, timeZone }) => [id, monthOf(localDayAt(at, timeZone))]),
  );
  const older = [...months.values()].sort()[0];
  if ([...months.values()].every((month) => month === older)) return verdicts;
  const isOlder = (id: string) => months.get(id) === older;
  const changes = input.changes.filter(({ accountId }) => isOlder(accountId));
  if (changes.length === 0) return verdicts;
  const again = guardChanges({
    ...input,
    accounts: input.accounts.filter(({ id }) => isOlder(id)),
    inFlight: input.inFlight.filter(({ accountId }) => isOlder(accountId)),
    changes,
  });
  let n = 0;
  return verdicts.map((one, at) => {
    return isOlder(input.changes[at]?.accountId ?? '') ? (again[n++] as GuardVerdict) : one;
  });
}

/** The eleven of Q41.130, by name. */
export const FAULTS = {
  forget_in_flight: () => ({ input: (input) => ({ ...input, inFlight: [] }) }),
  forget_open_days: () => ({ input: forgetOpenDays }),
  no_next_month: () => ({ answer: deafTo('next_month_cap', 'next_total_cap') }),
  no_total: () => ({ answer: deafTo('total_cap', 'next_total_cap') }),
  no_funds: () => ({ answer: deafTo('funds') }),
  ignore_since: () => ({ input: ofItems((item) => ({ ...item, since: null })) }),
  free_lowering: () => ({ answer: freeLowering }),
  linkedin_as_tiktok: () => ({
    input: ofAccounts((account) =>
      account.platform === 'linkedin' ? { ...account, platform: 'tiktok' } : account,
    ),
  }),
  utc_days: () => ({ input: ofAccounts((account) => ({ ...account, timeZone: 'UTC' })) }),
  half_rate: () => ({ input: ofRates(half) }),
  forget_left_month: () => ({ answer: forgetLeftMonth }),
} satisfies Record<string, () => Plant>;

/**
 * Three more, which `--plant all` leaves out (Q41.130 names eleven, and the first of these is too rare for 20,000
 * histories to find it surely); each has its kept case. The first two are for the rules of 22 December 2026: `since`
 * stays as it was before the change.
 */
export const MORE_FAULTS = {
  /** Meta gives a changed budget the days that are left of the week anew. */
  no_new_week: () => ({
    input: ofItems((item, { platform }) => (platform === 'meta' ? { ...item, since: null } : item)),
  }),
  /** Google starts the month anew when an end day moves. */
  no_moved_end_day: () => {
    const before = new Map<string, GuardItem['since']>();
    return {
      input: ofItems((item, { platform }) => {
        if (platform !== 'google') return item;
        if (item.since?.endDayMoved === true) {
          return { ...item, since: before.get(item.id) ?? null };
        }
        before.set(item.id, item.since);
        return item;
      }),
    };
  },
  /** The rates of the months the accounts stand in, as if none could rise later (Q41.129, 2). */
  no_rate_margin: () => ({ input: ofRates(withoutMargin) }),
} satisfies Record<string, () => Plant>;

export type FaultName = keyof typeof FAULTS | keyof typeof MORE_FAULTS;

const ALL: Readonly<Record<string, () => Plant>> = { ...FAULTS, ...MORE_FAULTS };
export const isFault = (name: string): name is FaultName => Object.hasOwn(ALL, name);

/** What `playHistory` takes to play one history with this fault. */
export function planted(name: FaultName): { plant: string; plants: Record<string, Plant> } {
  return { plant: name, plants: { [name]: (ALL[name] as () => Plant)() } };
}
