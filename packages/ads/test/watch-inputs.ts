// Generated inputs of the watchdog: those of the guard with limits near what is known.
import * as fc from 'fast-check';
import { localDayAt } from '../src/calendar.ts';
import type { GuardAccount, GuardInput } from '../src/guard.ts';
import { guardInput } from './guard-inputs.ts';

export const todayOf = (input: GuardInput, account: GuardAccount): string =>
  localDayAt(Date.parse(input.now), account.timeZone);
export const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

/**
 * The inputs of the guard without their changes, with limits near what is known: `near` says for the limit
 * of each account, the total and the funds how far above it lies, or leaves the generated one.
 */
export const watchInput: fc.Arbitrary<GuardInput> = fc
  .tuple(
    guardInput(),
    fc.array(
      fc.oneof(
        fc.constant(null),
        fc.integer({ min: 0, max: 60_000 }),
        fc.integer({ min: 60_000, max: 1_000_000 }),
      ),
      { minLength: 5, maxLength: 5 },
    ),
  )
  .map(([input, near]) => {
    const spentIn = (account: GuardAccount) => {
      const month = todayOf(input, account).slice(0, 7);
      return sum(account.spend.filter((s) => s.day.startsWith(month)).map((s) => s.minor));
    };
    const above = (n: number, known: number, given: number | null) => {
      const more = near[n] ?? null;
      return more === null || given === null ? given : known + more;
    };
    const accounts = input.accounts.map((account, n) => ({
      ...account,
      limitMinor: above(n, spentIn(account), account.limitMinor),
    }));
    const inTotal = sum(
      accounts.map((a) => Math.ceil(spentIn(a) * (a.currency === 'EUR' ? 1.1234 : 1))),
    );
    const ever = sum(
      accounts
        .filter(({ origin }) => origin === 'managed')
        .map((a) => a.spentBeforeMinor + sum(a.spend.map((s) => s.minor))),
    );
    const { total, funds } = input;
    return {
      ...input,
      changes: [],
      approved: [],
      accounts,
      total: { ...total, limitMinor: above(3, inTotal, total.limitMinor) },
      funds: funds && {
        ...funds,
        receivedMinor: above(4, ever, funds.receivedMinor) as number,
      },
    };
  });

/** An item of ours is active, or a start of one is in flight. */
export function runsOurs({ inFlight }: GuardInput, { id, items }: GuardAccount): boolean {
  const mine = inFlight.filter(({ accountId }) => accountId === id).map(({ action }) => action);
  const started = mine.flatMap((action) =>
    action.kind === 'set_status' && action.status === 'active' ? [action] : [],
  );
  const isMade = mine.some(({ kind }) => kind === 'create_campaign');
  return (
    items.some(
      (item) =>
        item.ours &&
        (item.status === 'active' || started.some(({ objectId }) => objectId === item.id)),
    ) ||
    (isMade && started.some(({ objectId }) => objectId === null))
  );
}
