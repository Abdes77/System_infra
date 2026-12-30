// What staff are told about the money at one TikTok account (TADMS26c; Q41.1266, TADM contract
// sections 6, points 14, 31 and 36, and 7, `deposit-settle`). Pure, as views.ts: typed facts of ours in,
// a value the schema accepts out. What is not known is null and never 0. Every amount that says what
// may be done follows the rule that does it (`putIn`, `leftMinor`, `maySettle`, `writeOffRoom`).
import {
  type DepositAccount,
  type DepositRow,
  ERROR_CLASSES,
  type PAUSE_CAUSES,
} from '@erp/api-contract-admin';
import type { Json } from '@erp/db';
import {
  type BalanceRow,
  type DepositFact,
  leftMinor,
  type ManagedPlatform,
  managedText,
  maySettle,
  moneyOf,
  putIn,
  type RequestState,
  writeOffReading,
  writeOffRoom,
} from '@erp/server';
import { actOf, currencyOf, type Named, pauseOf, type Refusal } from './views.ts';

export type AccountState = RequestState | 'none' | 'closed';

/** A stop or a pause of the account, as TADS has it. */
export interface StopFact {
  tenantId: string;
  cause: string;
  since: string;
  endsWhen: string | null;
}

/** Throws for a row of another customer; the error holds no value of the row. */
export function ownRow(tenantId: string | null, rows: readonly { tenantId: string | null }[]) {
  if (rows.some((row) => row.tenantId !== tenantId)) {
    throw new TypeError('a row is of another customer than the answer');
  }
}

/**
 * Which of several stops is said: the one that must end first, because while it holds the end of the
 * others changes nothing. One that nobody knows comes before all, so that no end is promised that may
 * not be the end. Of one cause, the older.
 */
const FIRST: readonly (typeof PAUSE_CAUSES)[number][] = [
  'unknown',
  'module_off',
  'plan_over',
  'unpaid',
  'portfolio',
  'page_access',
  'changed_outside',
  'platform',
  'staff',
  'tenant',
  'stopped',
  'funds',
  'total',
  'limit',
  'blind',
];

export function pauseAmong(tenantId: string | null, stops: readonly StopFact[]) {
  ownRow(tenantId, stops);
  const [first] = stops
    .map(pauseOf)
    .sort(
      (a, b) => FIRST.indexOf(a.cause) - FIRST.indexOf(b.cause) || a.since.localeCompare(b.since),
    );
  return first ?? null;
}

const CODE = /^[!-~]{1,100}$/;
/** The class and the code of a stored error; never its words. */
export function errorOf(stored: Json | null): DepositRow['error'] {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return null;
  const kind = ERROR_CLASSES.find((one) => one === stored.class) ?? 'unknown';
  const { code } = stored;
  return {
    class: kind,
    classText: managedText(`error.${kind}`),
    code: typeof code === 'string' && CODE.test(code) ? code : null,
  };
}

/** A row of `tenant.ads_deposits`. */
export interface DepositRowFact extends DepositFact {
  tenantId: string;
  accountId: string;
  currency: string;
  /** `balance_minor`: read before it was sent. */
  balanceBeforeMinor: number | null;
  createdAt: string;
  nextLookAt: string | null;
  note: string | null;
  error: Json | null;
}

/** One TikTok account with its rows. */
export interface AccountMoneyFacts {
  tenant: Named;
  platform: ManagedPlatform;
  accountId: string;
  externalId: string | null;
  state: AccountState;
  /** The account's, which is that of its deposits, never the one of today's budget; null: not known. */
  currency: string | null;
  timeZone: string | null;
  deposits: readonly DepositRowFact[];
  /** `tenant.ads_balances` as the store reads it; null: never looked at. */
  balance: BalanceRow | null;
  /** Known spending of the account and the last day of it (TADS); null: not known. */
  spentMinor: number | null;
  spentThrough: string | null;
  /**
   * The spending through the day of `writeOffReading` (blind: through the last settled day, that one or
   * later), as `writeOff` takes it; null: not known.
   */
  writeOffSpent: { day: string; minor: number } | null;
  lastPauseAt: string | null;
  stops: readonly StopFact[];
  /** What `managedSpendingRefusal` answers now: why no money may go into any account; null: it may. */
  spendingRefused: Refusal | null;
  /** The caller has `advertising.money`. */
  mayMoney: boolean;
  now: string;
}

/** Throws for a row of another customer or account, and for an amount that is not in its currency. */
export function checkRows(facts: AccountMoneyFacts): void {
  const rows = [...facts.deposits, ...(facts.balance ? [facts.balance] : [])];
  ownRow(facts.tenant.id, [...rows, ...facts.stops]);
  if (rows.some((row) => row.accountId !== facts.accountId)) {
    throw new TypeError('a row is of another account than the answer');
  }
  if (facts.deposits.some((row) => row.currency !== facts.currency)) {
    throw new TypeError('a row is of another currency than the answer');
  }
}

const storedOf = (facts: AccountMoneyFacts) => ({
  accountId: facts.accountId,
  currency: facts.currency,
  rows: [...facts.deposits].sort((a, b) => a.id.localeCompare(b.id)),
  balance: facts.balance,
});

/** Null: the spending is not known. */
function moneyAt(facts: AccountMoneyFacts) {
  const { spentMinor, now } = facts;
  return spentMinor === null
    ? null
    : // The zone only names the day of a blindness, which the money does not ask for.
      moneyOf(storedOf(facts), { spentMinor, timeZone: facts.timeZone ?? 'UTC', now });
}

/** At most what is left of our money at the account (`leftMinor`); null: not known. */
export function leftAtMostOf(facts: AccountMoneyFacts): number | null {
  checkRows(facts);
  const money = moneyAt(facts);
  if (money === null || facts.currency === null) return null;
  return leftMinor(money, { ...lastLookOf(facts), lastPauseAt: facts.lastPauseAt });
}

/** The balance that was read last, and when the last deposit ended. */
function lastLookOf({ balance, deposits }: AccountMoneyFacts) {
  const { balanceMinor = null, balanceReadAt = null } = balance ?? {};
  const ended = deposits
    .filter((row) => row.cause !== 'loss' && row.endedAt !== null)
    .map((row) => row.endedAt as string)
    .sort();
  return {
    balance:
      balanceMinor === null || balanceReadAt === null
        ? null
        : { minor: balanceMinor, readAt: balanceReadAt },
    lastDepositEndedAt: ended.at(-1) ?? null,
  };
}

/**
 * Whether nothing lies there for certain: a balance of nothing that was read after the last deposit
 * ended, while none may still arrive. The spending is not asked for: it only lowers what lies there.
 */
function isEmpty(facts: AccountMoneyFacts): boolean {
  const look = lastLookOf(facts);
  // Something was seen there, so that only a balance that proves it makes this 0.
  const rows = { rows: facts.deposits, spentMinor: 0, seenMinor: 1 };
  return (
    look.balance !== null &&
    look.balance.minor <= 0 &&
    leftMinor(rows, { ...look, lastPauseAt: null }) === 0
  );
}

/** Tax that TikTok's entry proved, or a loss (above 0) and its reversal (below 0); null: none shown. */
function ourCostOf(row: DepositFact): number | null {
  if (row.state !== 'done') return null;
  if (row.cause === 'loss') return -row.deltaMinor;
  if (!row.transfer || row.movedMinor === null || row.netMinor === null) return null;
  return Math.abs(row.movedMinor) - Math.abs(row.netMinor);
}

const WORDS = ['done', 'failed'] as const;

/** Whether staff may say what became of it, by either word, with any entry that could be its own. */
function settleOf(facts: AccountMoneyFacts, row: DepositRowFact) {
  const account = storedOf(facts);
  const entries = account.rows.filter((one) => one.cause === 'outside' && one.id !== row.id);
  const answers = WORDS.flatMap((was) =>
    [null, ...entries.map((one) => one.id)].map((entryOf) =>
      maySettle(account, { depositId: row.id, was, entryOf, now: facts.now }),
    ),
  );
  const refusals = answers.flatMap((answer) => (answer.ok ? [] : [answer]));
  const may = refusals.length < answers.length;
  const waits = refusals.flatMap(({ why, from }) => (why === 'twin_open' && from ? [from] : []));
  // `no_entry` alone never refuses every word, and is no code of the contract yet (TADMS27).
  const goes = row.state === 'ready' || row.state === 'sending';
  const why: Refusal = waits.length > 0 ? 'twin_open' : goes ? 'under_way' : 'not_open';
  const whyNot = may ? (facts.mayMoney ? null : 'no_right') : why;
  // One that lies behind us waits for the next long read of TikTok's list, not for a time.
  const from = whyNot === 'twin_open' ? (waits.sort()[0] ?? null) : null;
  return { ...actOf(whyNot), mayFrom: from !== null && from > facts.now ? from : null };
}

const GIVEN = 'given:';

export function depositRowOf(facts: AccountMoneyFacts, row: DepositRowFact): DepositRow {
  checkRows({ ...facts, deposits: [...facts.deposits, row] });
  const given = row.transactionId?.startsWith(GIVEN) === true;
  const unclear = row.cause === 'outside' && row.state === 'done' && !row.transfer;
  // Silence is no proof: such a deposit counts until its entry is found or staff settle it.
  const silent = row.failedHow === 'silence' && row.transactionId === null;
  const waits = row.state === 'unknown' || silent ? 'unknown' : unclear ? 'no_transfer' : null;
  const whyNot: Refusal | null =
    row.state === 'unknown'
      ? 'in_doubt'
      : row.state === 'sending'
        ? 'under_way'
        : facts.mayMoney
          ? null
          : 'no_right';
  return {
    id: row.id,
    tenantId: facts.tenant.id,
    tenantName: facts.tenant.name,
    platform: facts.platform,
    platformName: managedText(`platform.${facts.platform}`),
    accountId: facts.accountId,
    externalId: facts.externalId,
    deltaMinor: row.deltaMinor,
    movedMinor: row.movedMinor,
    netMinor: row.netMinor,
    ourCostMinor: ourCostOf(row),
    balanceBeforeMinor: row.balanceBeforeMinor,
    ...currencyOf(facts.currency),
    timeZone: facts.timeZone,
    cause: row.cause,
    causeText: managedText(`deposit_cause.${row.cause}`),
    state: row.state,
    stateText: managedText(`deposit_state.${row.state}`),
    failedHow: row.failedHow,
    // Its entry counts at another deposit: "it did not take place" would be wrong.
    failedHowText:
      row.failedHow && managedText(`deposit_failed.${given ? 'given' : row.failedHow}`),
    isTransfer: row.transfer,
    transactionId: given ? (row.transactionId as string).slice(GIVEN.length) : row.transactionId,
    createdAt: row.createdAt,
    sentAt: row.sentAt,
    endedAt: row.endedAt,
    nextLookAt: row.nextLookAt,
    waitsFor: waits === null ? null : 'staff',
    waitsForText: waits && managedText(`deposit_waits.${waits}`),
    error: errorOf(row.error),
    note: row.note,
    ...actOf(whyNot),
    settle: settleOf(facts, row),
  };
}

const WEEK_MS = 7 * 86_400_000;

/**
 * From when on the first look that is not a week old yet proves a gap, once TikTok's list was read by
 * then; null: none of them ever will. The rule itself is asked, for that instant: a deposit that ended
 * after a reading spoils it for good, and the day an account became unreadable counts as a reading too.
 */
function provesFrom(facts: AccountMoneyFacts, timeZone: string): string | null {
  const { balance, now } = facts;
  if (balance === null) return null;
  const { readings, suspendedSince, unreadableSince, closedByHandAt } = balance;
  const looks = [suspendedSince?.at ?? null, unreadableSince, closedByHandAt];
  for (const one of readings) looks.push(one.askedAt);
  const account = storedOf(facts);
  return (
    looks
      .flatMap((at) => (at === null ? [] : [Date.parse(at) + WEEK_MS]))
      .filter((from) => from > Date.parse(now))
      .sort((a, b) => a - b)
      .map((from) => new Date(from).toISOString())
      .find((at) => {
        const then = { ...account, balance: { ...balance, transfersLongReadAt: at } };
        return writeOffReading(then, { by: 'staff', timeZone, now: at }) !== null;
      }) ?? null
  );
}

/** What may be written off now, with the day of its reading; null both: nothing proves anything yet. */
function writeOffOf(facts: AccountMoneyFacts) {
  const { balance, spentMinor, writeOffSpent, timeZone, now } = facts;
  const account = storedOf(facts);
  const reading =
    timeZone === null ? null : writeOffReading(account, { by: 'staff', timeZone, now });
  const fits =
    reading !== null &&
    writeOffSpent !== null &&
    (reading.blind ? writeOffSpent.day >= reading.day : writeOffSpent.day === reading.day);
  const minor =
    reading && fits && spentMinor !== null && facts.currency !== null
      ? writeOffRoom(account, { reading, spentThroughMinor: writeOffSpent.minor, spentMinor })
      : null;
  const from = reading === null && timeZone !== null ? provesFrom(facts, timeZone) : null;
  const looked = timeZone !== null && (balance?.readings.length ?? 0) > 0;
  const whyNot: Refusal | null =
    reading === null
      ? looked || from !== null
        ? 'too_early'
        : 'not_known'
      : minor === null
        ? 'not_known'
        : minor === 0
          ? 'nothing_there'
          : facts.mayMoney
            ? null
            : 'no_right';
  return {
    writeOffMinor: minor,
    writeOffDay: minor === null ? null : (reading?.day ?? null),
    writeOff: {
      ...actOf(whyNot),
      mayFrom: from,
    },
  };
}

export function depositAccountOf(facts: AccountMoneyFacts): DepositAccount {
  checkRows(facts);
  const { balance, currency, deposits, mayMoney } = facts;
  const money = moneyAt(facts);
  const unsure = deposits.some((row) => row.state === 'unknown');
  const sending = deposits.some((row) => row.state === 'sending');
  const right: Refusal | null = mayMoney ? null : 'no_right';
  const none: Refusal | null = facts.externalId === null ? 'no_account' : null;
  // At an account that has ended, money only comes back.
  const ended: Refusal | null =
    facts.state === 'closed' || facts.state === 'left' ? 'closed' : null;
  const costs = deposits.map(ourCostOf).filter((cost) => cost !== null);
  return {
    tenantId: facts.tenant.id,
    tenantName: facts.tenant.name,
    platform: facts.platform,
    platformName: managedText(`platform.${facts.platform}`),
    accountId: facts.accountId,
    externalId: facts.externalId,
    state: facts.state,
    stateText: managedText(`account_state.${facts.state}`),
    ...currencyOf(currency),
    timeZone: facts.timeZone,
    putInMinor: money === null || currency === null ? null : putIn(money),
    spentMinor: currency === null ? null : facts.spentMinor,
    spentThrough: facts.spentMinor === null ? null : facts.spentThrough,
    balanceMinor: currency === null ? null : (balance?.balanceMinor ?? null),
    readAt: balance?.balanceReadAt ?? null,
    leftAtMostMinor: leftAtMostOf(facts),
    leftAtMostText: managedText('money.left_at_most'),
    ourCostMinor: currency === null ? null : costs.reduce((sum, cost) => sum + cost, 0),
    minInMinor: currency === null ? null : (balance?.minInMinor ?? null),
    maxBackMinor: currency === null ? null : (balance?.maxBackMinor ?? null),
    backAskedAt: balance?.backAskedAt ?? null,
    backAskedMinor: currency === null ? null : (balance?.backAskedMinor ?? null),
    ...writeOffOf(facts),
    pause: pauseAmong(facts.tenant.id, facts.stops),
    ...actOf(
      none ??
        (unsure ? 'in_doubt' : sending ? 'under_way' : (ended ?? facts.spendingRefused ?? right)),
    ),
    // Staff may ask for money back while a deposit is open: it is kept for the next claim. The gate of
    // managed spending never holds it.
    back: actOf(none ?? (!unsure && !sending && isEmpty(facts) ? 'nothing_there' : right)),
    rows: [...deposits]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .map((row) => depositRowOf(facts, row)),
  };
}
