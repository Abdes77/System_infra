// The rules the model runs, as one value, and the planted faults: wrong variants that live only here
// (Q41.1282; three were added by the review of TADMS20b, those about tax and late figures by TADMS20e, the one
// about the word of staff by TADMS20d). A run takes the value it is given, so a fault is one switch.
import type {
  AccountMoney,
  DepositFact,
} from '../../../../src/advertising/managed/deposit-amount.ts';
import * as amount from '../../../../src/advertising/managed/deposit-amount.ts';
import * as gap from '../../../../src/advertising/managed/deposit-gap.ts';
import * as loss from '../../../../src/advertising/managed/deposit-loss.ts';
import * as match from '../../../../src/advertising/managed/deposit-match.ts';
import * as settle from '../../../../src/advertising/managed/deposit-settle.ts';
import { DAY_MS, nextLookAt } from '../../../../src/advertising/managed/look-times.ts';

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
  gapReading: gap.gapReading,
  gapMinor: gap.gapMinor,
  autoWriteOff: gap.autoWriteOff,
  /** Spending counts for a write-off only when every day up to the reading's is settled. */
  spentThrough: (known: { minor: number; settled: boolean }): number | null =>
    known.settled ? known.minor : null,
  lossToReverse: loss.lossToReverse,
  leftMinor: loss.leftMinor,
  matchTransfers: match.matchTransfers,
  judgeDoubt: match.judgeDoubt,
  readListFrom: match.readListFrom,
  listedFrom: settle.listedFrom,
  maySettle: settle.maySettle,
  nextLookAt,
};
export type Rules = typeof rules;

const silent = (row: DepositFact) => row.state === 'failed' && row.failedHow === 'silence';
const daysLater = (at: string, days: number) =>
  new Date(Date.parse(at) + days * DAY_MS).toISOString();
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
  /** What the last reading shows is all that may still lie there, also with a deposit in on its way. */
  balance_is_left: {
    ...rules,
    leftMinor: (a, facts) =>
      facts.balance ? Math.max(0, facts.balance.minor) : rules.leftMinor(a, facts),
  },
  /** A balance that fell lowers what was put in: tax and spending nobody reported yet free money. */
  fallen_balance_frees: {
    ...rules,
    putIn: (a, how) =>
      Math.min(rules.putIn(a, how), Math.max(a.spentMinor, a.seenMinor ?? rules.putIn(a, how))),
  },
  /** Tax that was written off stays the customer's: booked as if it were spending. */
  tax_as_spending: { ...rules, putIn: (a) => rules.putIn(a, { losses: 'added_back' }) },
  /** Tax on top of a deposit makes room for a next one of that much more. */
  top_makes_room: {
    ...rules,
    putIn: (a, how) =>
      rules.putIn(
        withRows(
          a,
          a.rows.map((row) => {
            const top = row.deltaMinor > 0 ? (row.movedMinor ?? 0) - row.deltaMinor : 0;
            return top > 0 && row.netMinor !== null
              ? { ...row, netMinor: row.netMinor - top }
              : row;
          }),
        ),
        how,
      ),
  },
  /** A deposit in that may not have arrived hides that the money of a loss lies there again. */
  loss_behind_doubt: {
    ...rules,
    lossToReverse(a, balance, unreadSince) {
      const arrived = (row: DepositFact): DepositFact =>
        row.deltaMinor > 0 && (row.state === 'unknown' || silent(row))
          ? { ...row, state: 'done', failedHow: null }
          : row;
      return rules.lossToReverse(withRows(a, a.rows.map(arrived)), balance, unreadSince);
    },
  },
  /**
   * What was written off while the balance could not be read stands as far as the limit lets it when the account
   * is read again: spending that no figure shows yet looks like a loss.
   */
  blind_loss_stands: {
    ...rules,
    lossToReverse: (a, balance) => rules.lossToReverse(a, balance),
  },
  /** Q41.1242 to the letter: an entry of money back that no row fits came back besides, whoever took its place. */
  entry_astray: {
    ...rules,
    matchTransfers(accountId, rows, entries) {
      const { matched, outside } = rules.matchTransfers(accountId, rows, entries);
      const fits = ({ depositId, entry }: (typeof matched)[number]) => {
        const row = rows.find((one) => one.id === depositId);
        if (!row?.sentAt || row.transactionId === entry.id) return true;
        const inTime = Date.parse(row.sentAt) <= Date.parse(entry.at) + 10 * 60_000;
        return inTime && [entry.deltaMinor, entry.outOfCenterMinor].includes(row.deltaMinor);
      };
      const astray = matched.filter((pair) => !fits(pair)).map((pair) => pair.entry);
      return { matched: matched.filter(fits), outside: [...outside, ...astray] };
    },
  },
  /** Staff may call a deposit failed once those that asked for the same amount are listed, whoever took its entry. */
  failed_by_amount: {
    ...rules,
    maySettle(account, word) {
      const row = account.rows.find((one) => one.id === word.depositId);
      const alike = account.rows.filter(
        (one) => one.deltaMinor === row?.deltaMinor || one.id === word.entryOf,
      );
      return rules.maySettle({ ...account, rows: alike }, word);
    },
  },
  /** A write-off follows from the reading of yesterday, with the figures there are. */
  gap_of_yesterday: {
    ...rules,
    gapReading: ({ listReadAt, readings, now, ...more }) =>
      rules.gapReading({
        ...more,
        readings: readings.filter((one) => one.day < now.slice(0, 10)),
        listReadAt: listReadAt === null ? null : daysLater(listReadAt, 6),
        now: daysLater(now, 7),
      }),
    spentThrough: ({ minor }) => minor,
  },
} satisfies Record<string, Rules>;
export type Fault = keyof typeof faults;
