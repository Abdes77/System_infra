// The rules the model runs, as one value, and the planted faults: wrong variants that live only here
// (Q41.1282; the last three were added by the review of TADMS20b). A run takes the value it is given, so a
// fault is one switch.
import type {
  AccountMoney,
  DepositFact,
} from '../../../../src/advertising/managed/deposit-amount.ts';
import * as amount from '../../../../src/advertising/managed/deposit-amount.ts';
import * as loss from '../../../../src/advertising/managed/deposit-loss.ts';
import * as match from '../../../../src/advertising/managed/deposit-match.ts';
import { nextLookAt } from '../../../../src/advertising/managed/look-times.ts';

export const rules = {
  putIn: amount.putIn,
  unexplained: amount.unexplained,
  seenAtReading: amount.seenAtReading,
  outAtReading: amount.outAtReading,
  nextBase: amount.nextBase,
  freeMinor: amount.freeMinor,
  monthMinor: amount.monthMinor,
  amountIn: amount.amountIn,
  amountBack: loss.amountBack,
  lossRoom: loss.lossRoom,
  lossToReverse: loss.lossToReverse,
  leftMinor: loss.leftMinor,
  matchTransfers: match.matchTransfers,
  judgeDoubt: match.judgeDoubt,
  readListFrom: match.readListFrom,
  nextLookAt,
};
export type Rules = typeof rules;

const silent = (row: DepositFact) => row.state === 'failed' && row.failedHow === 'silence';
const withRows = (a: AccountMoney, rows: DepositFact[]): AccountMoney => ({ ...a, rows });

export const faults = {
  /** An entry of the list goes to a row that failed, also with a certain answer, before any other. */
  match_failed_first: {
    ...rules,
    matchTransfers(accountId, rows, entries) {
      const failed = rows
        .filter((row) => row.state === 'failed' && row.transactionId === null)
        .map((row) => ({ ...row, state: 'done' as const, failedHow: null }));
      const known = new Set(rows.map((row) => row.transactionId));
      const fresh = entries.filter((entry) => !known.has(entry.id));
      const { matched } = rules.matchTransfers(accountId, failed, fresh);
      const row = new Set(matched.map((pair) => pair.depositId));
      const entry = new Set(matched.map((pair) => pair.entry.id));
      const rest = rules.matchTransfers(
        accountId,
        rows.filter((one) => !row.has(one.id)),
        entries.filter((one) => !entry.has(one.id)),
      );
      return { matched: [...matched, ...rest.matched], outside: rest.outside };
    },
  },
  /** What the list does not show for a day never left: it no longer counts as put in. */
  silence_is_proof: {
    ...rules,
    putIn: (a, how) =>
      rules.putIn(
        withRows(
          a,
          a.rows.filter((row) => row.deltaMinor < 0 || !silent(row)),
        ),
        how,
      ),
  },
  /** What was put in is the known spending and the balance, without our own list of deposits. */
  trust_balance: { ...rules, putIn: (a, how) => rules.putIn(withRows(a, []), how) },
  /**
   * Money asked back counts as returned from the moment it is asked, until the platform refuses. `silence`
   * is among it: with one account nothing is sent while a row is open, so only then it could show.
   */
  back_counts_early: {
    ...rules,
    putIn: (a, how) =>
      rules.putIn(
        withRows(
          a,
          a.rows.map((row) =>
            row.deltaMinor < 0 &&
            (row.state === 'sending' || row.state === 'unknown' || silent(row))
              ? { ...row, state: 'done' }
              : row,
          ),
        ),
        how,
      ),
  },
  /** The base of the month is forgotten: a gap of an old month counts as spending of the new one. */
  old_gap_again: {
    ...rules,
    monthMinor: (input) => rules.monthMinor({ ...input, baseMinor: null }),
  },
  /** A loss stands for good, also when its money lies there again. */
  loss_not_reversed: { ...rules, lossToReverse: () => 0 },
  /** The limit of the month holds nothing back. */
  limit_ignored: {
    ...rules,
    amountIn: (input) => rules.amountIn({ ...input, monthMinor: input.freeMinor }),
  },
  /** A deposit in doubt stays open until staff answer, however often the list did not have it. */
  doubt_never_ends: { ...rules, judgeDoubt: () => 'ask_staff' },
  /** The list shows money that somebody put in by hand, and nobody writes it down. */
  hand_ignored: {
    ...rules,
    matchTransfers(accountId, rows, entries) {
      const { matched, outside } = rules.matchTransfers(accountId, rows, entries);
      return { matched, outside: outside.filter((entry) => entry.deltaMinor < 0) };
    },
  },
} satisfies Record<string, Rules>;
export type Fault = keyof typeof faults;
