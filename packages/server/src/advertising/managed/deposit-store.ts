// The store of the deposits and of the last look at each balance (Q41.1201, Q41.1240; TADM contract
// sections 6, points 10, 14 and 17, and 7, `deposit-store`): the only file that reads and writes
// `tenant.ads_deposits` and `tenant.ads_balances`. Everything works inside the caller's transaction and
// takes `now`. No row is ever deleted.
//
// Locks: the balance of the account first, then its deposits by id. Every write goes through `lock`, which
// makes the balance row when there is none, so two writers of one account always go one after the other and
// each one reads what the other left.
//
// A reading, a claim and the end of a deposit may overlap: a balance is asked for, money is sent, and only
// then the balance arrives. So nothing here follows from who writes first. `balance_read_at` is when the
// balance was ASKED FOR, and what came after that instant is told by the times of the rows. Where nobody can
// know whether the balance held the money already, the numbers take the side on which less may be sent.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { localDay } from '@erp/money';
import {
  type AccountMoney,
  big,
  type DepositFact,
  nextBase,
  num,
  outAtReading,
  seenAtReading,
  sizeOf,
} from './deposit-amount.ts';
import type { DatedReading } from './deposit-gap.ts';
import { lossToReverse } from './deposit-loss.ts';
import type { TransferEntry } from './deposit-match.ts';
import { DAY_MS, instant, millis } from './look-times.ts';

/** A row of `tenant.ads_balances`. Money in whole minor units, instants as ISO texts in UTC. */
export interface BalanceRow {
  tenantId: string;
  accountId: string;
  balanceMinor: number | null;
  /** When the balance was asked for. */
  balanceReadAt: string | null;
  seenMinor: number | null;
  minInMinor: number | null;
  maxBackMinor: number | null;
  outMinor: number | null;
  baseMonth: string | null;
  baseMinor: number | null;
  transfersReadAt: string | null;
  transfersLongReadAt: string | null;
  smallSince: string | null;
  backSince: string | null;
  backAskedAt: string | null;
  backAskedMinor: number | null;
  /** The last reading of each day, the newest `KEPT_DAYS`, oldest first; without the marked entry. */
  readings: DatedReading[];
  /** The marked entry of `readings`: the first reading that found the account suspended. */
  suspendedSince: { day: string; at: string } | null;
  unreadableSince: string | null;
  closedByHandAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredAccount {
  accountId: string;
  /** Of its deposits; null: it has none. */
  currency: string | null;
  /** By id, which is the order in which they were made. */
  rows: DepositFact[];
  balance: BalanceRow | null;
}

type Tx = Pick<TenantWriteTx, 'query' | 'tenantId'>;
type DbRow = Record<string, unknown>;
type SqlType = 'text' | 'uuid' | 'bigint' | 'timestamptz' | 'jsonb' | 'boolean' | 'int';

const BALANCE: Readonly<Record<keyof Omit<BalanceRow, 'suspendedSince'>, [string, SqlType]>> = {
  tenantId: ['tenant_id', 'uuid'],
  accountId: ['account_id', 'uuid'],
  balanceMinor: ['balance_minor', 'bigint'],
  balanceReadAt: ['balance_read_at', 'timestamptz'],
  seenMinor: ['seen_minor', 'bigint'],
  minInMinor: ['min_in_minor', 'bigint'],
  maxBackMinor: ['max_back_minor', 'bigint'],
  outMinor: ['out_minor', 'bigint'],
  baseMonth: ['base_month', 'text'],
  baseMinor: ['base_minor', 'bigint'],
  transfersReadAt: ['transfers_read_at', 'timestamptz'],
  transfersLongReadAt: ['transfers_long_read_at', 'timestamptz'],
  smallSince: ['small_since', 'timestamptz'],
  backSince: ['back_since', 'timestamptz'],
  backAskedAt: ['back_asked_at', 'timestamptz'],
  backAskedMinor: ['back_asked_minor', 'bigint'],
  readings: ['readings', 'jsonb'],
  unreadableSince: ['unreadable_since', 'timestamptz'],
  closedByHandAt: ['closed_by_hand_at', 'timestamptz'],
  closedAt: ['closed_at', 'timestamptz'],
  createdAt: ['created_at', 'timestamptz'],
  updatedAt: ['updated_at', 'timestamptz'],
};

const DEPOSIT = {
  id: ['id', 'uuid'],
  deltaMinor: ['delta_minor', 'bigint'],
  movedMinor: ['moved_minor', 'bigint'],
  cause: ['cause', 'text'],
  state: ['state', 'text'],
  failedHow: ['failed_how', 'text'],
  sentAt: ['sent_at', 'timestamptz'],
  transactionId: ['transaction_id', 'text'],
  transfer: ['is_transfer', 'boolean'],
  netMinor: ['net_minor', 'bigint'],
  endedAt: ['ended_at', 'timestamptz'],
} as const satisfies Record<keyof DepositFact, [string, SqlType]>;
/** What a write may set beside the members of a fact. */
const MORE = {
  accountId: ['account_id', 'uuid'],
  currency: ['currency', 'text'],
  requestId: ['request_id', 'text'],
  balanceMinor: ['balance_minor', 'bigint'],
  balanceSinceMinor: ['balance_since_minor', 'bigint'],
  reads: ['reads', 'int'],
  lastCompleteAt: ['last_complete_at', 'timestamptz'],
  lookedAt: ['looked_at', 'timestamptz'],
  pausedSeconds: ['paused_seconds', 'int'],
  nextAt: ['next_at', 'timestamptz'],
  note: ['note', 'text'],
} as const satisfies Record<string, [string, SqlType]>;
const WRITTEN: Readonly<Record<string, readonly [string, SqlType]>> = { ...DEPOSIT, ...MORE };
type DepositPatch = Partial<
  Omit<DepositFact, 'id'> & Record<keyof typeof MORE, string | number | null>
>;

/** A bigint comes as a text. One beyond the safe integers throws: a wrong amount is worse than none. */
function fromDb(value: unknown, type: SqlType): unknown {
  if (value === null || value === undefined) return null;
  if (type === 'bigint') return num(BigInt(value as string));
  return value instanceof Date ? value.toISOString() : value;
}

const factOf = (row: DbRow, prefix = ''): DepositFact =>
  Object.fromEntries(
    Object.entries(DEPOSIT).map(([key, [name, type]]) => [key, fromDb(row[prefix + name], type)]),
  ) as unknown as DepositFact;

type StoredReading = DatedReading & { suspended?: boolean };

function balanceOf(row: DbRow): BalanceRow {
  const all = Object.fromEntries(
    Object.entries(BALANCE).map(([key, [name, type]]) => [key, fromDb(row[`b_${name}`], type)]),
  ) as unknown as Omit<BalanceRow, 'suspendedSince'>;
  const readings: DatedReading[] = [];
  let suspendedSince: BalanceRow['suspendedSince'] = null;
  for (const one of all.readings as StoredReading[]) {
    const { day } = one;
    const askedAt = instant(one.askedAt);
    if (one.suspended === true) suspendedSince = { day, at: askedAt };
    else readings.push({ day, askedAt, balanceMinor: num(big(one.balanceMinor)) });
  }
  return { ...all, readings, suspendedSince };
}

const SELECT = [
  ...Object.values(BALANCE).map(([name]) => `b.${name} as b_${name}`),
  ...[...Object.values(DEPOSIT), MORE.currency, MORE.balanceSinceMinor].map(
    ([name]) => `d.${name} as d_${name}`,
  ),
].join(', ');

interface Loaded extends StoredAccount {
  /** `balance_since_minor` by the id of the deposit. */
  since: Map<string, number | null>;
}

/** In one statement: a claim between two would show its row without what it adds to `seen_minor`. */
async function load(tx: Tx, accountId: string): Promise<Loaded> {
  const found = await tx.query<DbRow>(
    `select ${SELECT} from (select $1::uuid as tenant_id, $2::uuid as account_id) a
       left join tenant.ads_balances b
         on b.tenant_id = a.tenant_id and b.account_id = a.account_id
       left join tenant.ads_deposits d
         on d.tenant_id = a.tenant_id and d.account_id = a.account_id
      order by d.id`,
    [tx.tenantId, accountId],
  );
  const deposits = found.filter((row) => row.d_id !== null);
  const currencies = new Set(deposits.map((row) => row.d_currency as string));
  if (currencies.size > 1) throw new Error('the deposits of one account are of two currencies');
  return {
    accountId,
    currency: [...currencies][0] ?? null,
    rows: deposits.map((row) => factOf(row, 'd_')),
    balance: found[0] && found[0].b_account_id !== null ? balanceOf(found[0]) : null,
    since: new Map(
      deposits.map((row) => [
        row.d_id as string,
        fromDb(row.d_balance_since_minor, 'bigint') as number | null,
      ]),
    ),
  };
}

/** The account, locked until the caller's transaction ends: its balance row, then its deposits by id. */
async function lock(tx: Tx, accountId: string): Promise<Loaded & { balance: BalanceRow }> {
  const key = [tx.tenantId, accountId];
  await tx.query(
    `insert into tenant.ads_balances (tenant_id, account_id) values ($1::uuid, $2::uuid)
     on conflict (tenant_id, account_id) do nothing`,
    key,
  );
  const mine = 'where tenant_id = $1::uuid and account_id = $2::uuid';
  await tx.query(`select 1 from tenant.ads_balances ${mine} for update`, key);
  await tx.query(`select 1 from tenant.ads_deposits ${mine} order by id for update`, key);
  const account = await load(tx, accountId);
  const { balance } = account;
  if (balance === null) throw new Error('the locked balance is gone');
  return { ...account, balance };
}

/** A lock makes the balance row when there is none, or the first two callers of an account would not meet. */
export async function readAccount(
  tx: TenantReadTx | TenantWriteTx,
  accountId: string,
  how?: 'for update',
): Promise<StoredAccount> {
  const { since: _, ...account } =
    how === 'for update' ? await lock(tx, accountId) : await load(tx, accountId);
  return account;
}

/** `$3, $4, …` with their columns and types, for the values of a patch. */
function columnsOf(
  patch: Readonly<Record<string, unknown>>,
  known: Readonly<Record<string, readonly [string, SqlType]>>,
) {
  const params: unknown[] = [];
  const columns = Object.entries(patch).map(([key, value]) => {
    const column = known[key];
    if (column === undefined) throw new Error(`no column for ${key}`);
    const [name, type] = column;
    params.push(type === 'jsonb' ? JSON.stringify(value) : value);
    // The text first: a driver may encode a text given as jsonb once more, into a JSON string.
    const cast = type === 'jsonb' ? 'text::jsonb' : type;
    return { name, value: `$${params.length + 2}::${cast}` };
  });
  return { params, columns, set: columns.map((c) => `${c.name} = ${c.value}`).join(', ') };
}

async function writeBalance(
  tx: Tx,
  accountId: string,
  patch: Partial<Omit<BalanceRow, 'readings' | 'suspendedSince'>> & { readings?: StoredReading[] },
): Promise<void> {
  const { params, set } = columnsOf(patch, BALANCE);
  await tx.query(
    `update tenant.ads_balances set ${set}, updated_at = now()
      where tenant_id = $1::uuid and account_id = $2::uuid`,
    [tx.tenantId, accountId, ...params],
  );
}

const RETURNED = Object.values(DEPOSIT)
  .map(([name]) => name)
  .join(', ');

async function writeRow(tx: Tx, id: string, patch: DepositPatch): Promise<DepositFact> {
  const { params, set } = columnsOf(patch, WRITTEN);
  const [row] = await tx.query<DbRow>(
    `update tenant.ads_deposits set ${set}, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid returning ${RETURNED}`,
    [tx.tenantId, id, ...params],
  );
  if (!row) throw new Error('the locked deposit is gone');
  return factOf(row);
}

/** Null: the account has an open deposit already, whoever made it. */
async function makeRow(tx: Tx, patch: DepositPatch): Promise<DepositFact | null> {
  const { params, columns } = columnsOf(patch, WRITTEN);
  const [row] = await tx.query<DbRow>(
    `insert into tenant.ads_deposits (tenant_id, id, ${columns.map((c) => c.name).join(', ')})
     values ($1::uuid, $2::uuid, ${columns.map((c) => c.value).join(', ')})
     on conflict (tenant_id, account_id) where state in ('ready', 'sending', 'unknown') do nothing
     returning ${RETURNED}`,
    [tx.tenantId, newId(), ...params],
  );
  return row ? factOf(row) : null;
}

/** A deposit of ours: no loss, and none that only the list told us of. */
const isOwn = (row: DepositFact) => row.cause !== 'loss' && row.cause !== 'outside';
const isOpen = (row: DepositFact) => row.state === 'sending' || row.state === 'unknown';

// ---------- what a balance says, and what it cannot ----------

/** A balance and when it was asked for. */
type Asked = { askedAt: string; balanceMinor: number };

/** Its end, or for an entry of the list its movement, does not lie before the balance was asked for. */
function endedSince(row: DepositFact, askedAt: string): boolean {
  if (row.cause === 'loss' || row.state === 'ready') return false;
  if (row.cause === 'outside') return row.state === 'done' && (row.sentAt ?? askedAt) >= askedAt;
  return row.endedAt !== null && row.endedAt >= askedAt;
}

/**
 * The rows as they were when the balance was asked for: what ended since was in doubt then. So `out_minor` is
 * the same whether the end or the reading is written first, and never too high: money in that arrived after
 * the balance was asked for may be missing in it.
 */
const rowsAt = (rows: readonly DepositFact[], askedAt: string): DepositFact[] =>
  rows.map((row) =>
    endedSince(row, askedAt) ? { ...row, state: 'sending', failedHow: null, endedAt: null } : row,
  );

/**
 * The balance with every deposit of the rows in it, as `lossToReverse` and `correctLosses` want it: money in
 * that was done after the balance was asked for is added. Without it that money would look like a loss.
 */
export function balanceWithRows(rows: readonly DepositFact[], asked: Asked): number {
  const askedAt = instant(asked.askedAt);
  let balance = big(asked.balanceMinor);
  for (const row of rows) {
    const counts = row.deltaMinor > 0 && row.state === 'done' && endedSince(row, askedAt);
    if (counts) balance += sizeOf(row);
  }
  return num(balance);
}

/**
 * Whether money back was claimed at or after that instant: then the balance may lack it, and nothing says so.
 * Also when it was refused since: when a reading is written, that may not be known yet.
 */
const overlapsBack = (rows: readonly DepositFact[], askedAt: string): boolean =>
  rows.some(
    (row) => isOwn(row) && row.deltaMinor < 0 && row.sentAt !== null && row.sentAt >= askedAt,
  );

/**
 * What a deposit of ours adds to `seen_minor` beside the last reading; a pure function of the row, so the
 * order of the writes says nothing. Money in that was claimed since then counts until it certainly never
 * arrived. Money back counts as gone when it is done and the balance certainly still had it: it was claimed
 * after a dated reading, one that no claim of money back overlaps. Else the balance may lack it already, and
 * it would be taken off twice; the next reading puts that right.
 */
function sinceReading(row: DepositFact, last: { askedAt: string | null; dated: boolean }): bigint {
  const { askedAt, dated } = last;
  if (askedAt === null || !isOwn(row) || row.sentAt === null || row.sentAt < askedAt) return 0n;
  if (row.deltaMinor < 0) return row.state === 'done' && dated ? -sizeOf(row) : 0n;
  const never = row.state === 'ready' || (row.state === 'failed' && row.failedHow !== 'silence');
  return never ? 0n : sizeOf(row);
}

/** Moves `seen_minor` with a row, in the transaction that changes the row. `before` null: it is new. */
async function followSeen(
  tx: Tx,
  balance: BalanceRow,
  before: DepositFact | null,
  after: DepositFact,
): Promise<void> {
  const { seenMinor, balanceReadAt: askedAt } = balance;
  if (seenMinor === null) return;
  const last = { askedAt, dated: balance.readings.some((one) => one.askedAt === askedAt) };
  const change = sinceReading(after, last) - (before ? sinceReading(before, last) : 0n);
  if (change === 0n) return;
  await writeBalance(tx, balance.accountId, { seenMinor: num(big(seenMinor) + change) });
}

/**
 * Since when the balance counts as 0 because nobody can read it: the earliest of the suspension and, for a
 * closed account, of `unreadable_since` and a `closed_by_hand_at` with no reading after it. Null: it is read,
 * or an open account only fails to answer.
 */
export function blindSince(
  balance: BalanceRow | null,
  timeZone: string,
): { day: string; at: string } | null {
  if (balance === null) return null;
  const { suspendedSince, unreadableSince, closedByHandAt, balanceReadAt } = balance;
  const since = suspendedSince === null ? [] : [suspendedSince];
  if (balance.closedAt !== null) {
    const readAfter = closedByHandAt !== null && (balanceReadAt ?? '') > closedByHandAt;
    for (const at of [unreadableSince, readAfter ? null : closedByHandAt]) {
      if (at !== null) since.push({ day: localDay(new Date(millis(at)), timeZone), at });
    }
  }
  return since.sort((a, b) => millis(a.at) - millis(b.at))[0] ?? null;
}

/** How long a closed account must have been unreadable before its last reading says nothing any more. */
const BLIND_MS = 7 * DAY_MS;

/**
 * What the rules of money get of a stored account. `seenMinor` is left out while the account is suspended,
 * and once nobody could read a closed one for 7 days: else a write-off would free nothing (Q41.1243).
 */
export function moneyOf(
  account: StoredAccount,
  at: { spentMinor: number; timeZone: string; now: string },
): AccountMoney {
  const { rows, balance } = account;
  const blind = blindSince(balance, at.timeZone);
  const leftOut =
    blind !== null &&
    (balance?.suspendedSince !== null || millis(at.now) - millis(blind.at) >= BLIND_MS);
  return {
    rows,
    spentMinor: at.spentMinor,
    seenMinor: leftOut ? null : (balance?.seenMinor ?? null),
  };
}

// ---------- the readings ----------

/** A write-off needs a reading that is 7 days old and a list read 5 days after it; 21 leave room for both. */
const KEPT_DAYS = 21;

const stored = (readings: readonly DatedReading[], mark: BalanceRow['suspendedSince']) => [
  ...readings,
  ...(mark ? [{ day: mark.day, askedAt: mark.at, balanceMinor: 0, suspended: true }] : []),
];

export interface ReadingInput {
  accountId: string;
  balanceMinor: number;
  minInMinor: number | null;
  maxBackMinor: number | null;
  /** The known spending at this reading. */
  spentMinor: number;
  timeZone: string;
  /** The day and the month of the account's zone at `askedAt`. */
  day: string;
  month: string;
  askedAt: string;
  suspended: boolean;
  now: string;
}

/**
 * Stores a reading of the balance. False: it is older than the one that stands, and nothing is written.
 * Called by `applyReading` (deposit-settle.ts) alone; throws while a loss is still to be reversed by this
 * reading, because `out_minor` and with it the base of the next month would be too high. `suspended`: the 0
 * of such an account says nothing, so only the mark is written, and the first one stays.
 */
export async function noteReading(tx: TenantWriteTx, input: ReadingInput): Promise<boolean> {
  const { accountId, balanceMinor, spentMinor, timeZone, day, month } = input;
  const askedAt = instant(input.askedAt);
  if (localDay(new Date(askedAt), timeZone) !== day || month !== day.slice(0, 7)) {
    throw new RangeError('the day of a reading is not the one of its instant');
  }
  const { rows, balance, since } = await lock(tx, accountId);
  if (balance.balanceReadAt !== null && askedAt < balance.balanceReadAt) return false;
  const mark = balance.suspendedSince;
  if (input.suspended) {
    // The first one by the time it was asked for, whichever arrives first.
    if (mark === null || askedAt < mark.at) {
      const readings = stored(balance.readings, { day, at: askedAt });
      await writeBalance(tx, accountId, { readings });
    }
    return true;
  }

  const lies = balanceWithRows(rows, { askedAt, balanceMinor });
  const known = { rows, spentMinor, seenMinor: null };
  if (lossToReverse(known, lies, blindSince(balance, timeZone)?.at) > 0) {
    throw new Error('a loss has to be reversed before this reading is stored');
  }

  const dated = !overlapsBack(rows, askedAt);
  const seen = rows.reduce(
    (sum, row) => sum + sinceReading(row, { askedAt, dated }),
    big(seenAtReading({ spentMinor, balanceMinor })),
  );
  const base = nextBase(
    { month: balance.baseMonth, baseMinor: balance.baseMinor, outMinor: balance.outMinor },
    { month, outMinor: outAtReading({ ...known, rows: rowsAt(rows, askedAt) }, balanceMinor) },
  );
  const readings = dated
    ? [...balance.readings.filter((one) => one.day !== day), { day, askedAt, balanceMinor }].slice(
        -KEPT_DAYS,
      )
    : balance.readings.filter((one) => one.askedAt !== askedAt);
  // A suspension, or a failed look, that came after this balance was asked for goes on.
  const goesOn = (at: string | null | undefined) => at != null && at > askedAt;
  await writeBalance(tx, accountId, {
    balanceMinor,
    balanceReadAt: askedAt,
    seenMinor: num(seen),
    minInMinor: input.minInMinor,
    maxBackMinor: input.maxBackMinor,
    outMinor: base.outMinor,
    baseMonth: base.month,
    baseMinor: base.baseMinor,
    readings: stored(readings, goesOn(mark?.at) ? mark : null),
    unreadableSince: goesOn(balance.unreadableSince) ? balance.unreadableSince : null,
  });

  // The highest balance since money in was sent, the lowest since money back was. One that ended after the
  // balance was asked for was in doubt then.
  for (const row of rows) {
    if (!isOwn(row) || row.sentAt === null || row.sentAt > askedAt) continue;
    if (!isOpen(row) && !endedSince(row, askedAt)) continue;
    const before = since.get(row.id) ?? balanceMinor;
    const further = row.deltaMinor > 0 ? Math.max : Math.min;
    await writeRow(tx, row.id, { balanceSinceMinor: further(before, balanceMinor) });
  }
  return true;
}

/** The balance could not be read. The first time stays, until a reading that was asked for later succeeds. */
export async function noteUnreadable(
  tx: TenantWriteTx,
  input: { accountId: string; now: string },
): Promise<void> {
  const now = instant(input.now);
  const { balance } = await lock(tx, input.accountId);
  if (balance.balanceReadAt !== null && now < balance.balanceReadAt) return;
  if (balance.unreadableSince !== null && balance.unreadableSince <= now) return;
  await writeBalance(tx, input.accountId, { unreadableSince: now });
}

/**
 * A list of transfers was read to its end. `readAt`: when the read began, because a transfer made while it went
 * may be missing in it. Each instant only moves forward, so an older read that arrives later changes nothing.
 */
export async function noteTransfersRead(
  tx: TenantWriteTx,
  input: { accountId: string; readAt: string; long: boolean; now: string },
): Promise<void> {
  const readAt = instant(input.readAt);
  const { balance } = await lock(tx, input.accountId);
  const later = (stands: string | null) => stands === null || stands < readAt;
  const patch = {
    ...(later(balance.transfersReadAt) ? { transfersReadAt: readAt } : {}),
    ...(input.long && later(balance.transfersLongReadAt) ? { transfersLongReadAt: readAt } : {}),
  };
  if (Object.keys(patch).length > 0) await writeBalance(tx, input.accountId, patch);
}

/**
 * Lowers `out_minor` and `base_minor` by `byMinor`; below 0 raises them; null stays null. `moved`: when the
 * money moved, null for a loss or a proven tax, which lower both. Money that moved in the month of the base or
 * later leaves the base alone; money that moved after the last reading leaves `out_minor` alone too.
 */
export async function lowerBase(
  tx: TenantWriteTx,
  input: { accountId: string; byMinor: number; moved: { month: string; at: string } | null },
): Promise<void> {
  const { accountId, moved } = input;
  const by = big(input.byMinor);
  const { balance } = await lock(tx, accountId);
  const { baseMonth, balanceReadAt } = balance;
  const inBase = moved === null || baseMonth === null || moved.month < baseMonth;
  const inOut = moved === null || balanceReadAt === null || instant(moved.at) <= balanceReadAt;
  const lowered = (amount: number | null) => (amount === null ? null : num(big(amount) - by));
  await writeBalance(tx, accountId, {
    outMinor: inOut ? lowered(balance.outMinor) : balance.outMinor,
    baseMinor: inBase ? lowered(balance.baseMinor) : balance.baseMinor,
  });
}

// ---------- the deposits ----------

function sameCurrency(account: StoredAccount, currency: string): void {
  if (account.currency !== null && account.currency !== currency) {
    throw new Error('the account has deposits of another currency');
  }
}

export interface ClaimInput {
  accountId: string;
  deltaMinor: number;
  currency: string;
  cause: DepositFact['cause'];
  requestId: string;
  /** The balance that was read before. */
  balanceMinor: number;
  now: string;
}

/**
 * The claim of a deposit, before its call: makes the row, or takes the one that is `ready`, and sets it
 * `sending`; its doubt begins anew (contract section 6, point 17). Null: another one is open.
 */
export async function claimRow(tx: TenantWriteTx, input: ClaimInput): Promise<DepositFact | null> {
  const { accountId } = input;
  const account = await lock(tx, accountId);
  sameCurrency(account, input.currency);
  if (account.rows.some(isOpen)) return null;
  const ready = account.rows.find((row) => row.state === 'ready');
  const patch: DepositPatch = {
    accountId,
    deltaMinor: num(big(input.deltaMinor)),
    currency: input.currency,
    cause: input.cause,
    state: 'sending',
    requestId: input.requestId,
    sentAt: instant(input.now),
    balanceMinor: num(big(input.balanceMinor)),
    balanceSinceMinor: null,
    reads: 0,
    pausedSeconds: 0,
    lastCompleteAt: null,
    lookedAt: null,
  };
  const claimed = ready ? await writeRow(tx, ready.id, patch) : await makeRow(tx, patch);
  if (claimed !== null) await followSeen(tx, account.balance, ready ?? null, claimed);
  return claimed;
}

/**
 * What an entry of TikTok's list writes, so that none can break the table's checks and with them every read of
 * the list. `rowDeltaMinor`: of the row it is given to; null: a new `outside` row. `netMinor`: what the entry
 * proves as the amount without tax (`matchTransfers`). `transfer` is for a new row alone. Null: nothing moved.
 * Money back: `net_minor` is the amount of the entry that is nearer to 0 where its two amounts differ, so what
 * the row costs us is `moved_minor` less `net_minor` by their sizes, in both directions.
 */
export function entryColumns(
  entry: TransferEntry,
  netMinor: number | null,
  rowDeltaMinor: number | null,
): {
  deltaMinor: number;
  movedMinor: number | null;
  netMinor: number | null;
  transfer: boolean;
} | null {
  const whole = num(big(entry.outOfCenterMinor));
  const untaxed = num(big(entry.deltaMinor));
  if (whole === 0 && untaxed === 0) return null;
  const sign = Math.sign(rowDeltaMinor ?? (whole || untaxed));
  const hasSign = (amount: number) => Math.sign(amount) === sign;
  const within = (amount: number, most: number) => Math.abs(amount) <= Math.abs(most);
  let moved: number | null = null;
  for (const amount of [whole, untaxed]) {
    if (hasSign(amount) && (moved === null || !within(amount, moved))) moved = amount;
  }
  const proven =
    netMinor !== null && moved !== null && hasSign(netMinor) && within(netMinor, moved);
  let net = proven ? netMinor : null;
  // Money back counts with the smallest amount that is known (`sizeOf`), and `moved_minor` holds the one of the
  // entry that is farther from 0. So the nearer one stands in `net_minor`, whatever `netMinor` says: else what
  // TikTok kept of money back would count as returned, and be sent once more.
  if (sign < 0) {
    for (const amount of [whole, untaxed]) {
      const nearer = hasSign(amount) && amount !== moved && (net === null || within(amount, net));
      if (nearer) net = amount;
    }
  }
  const own = hasSign(untaxed) && (whole === 0 || within(untaxed, whole));
  return {
    deltaMinor: rowDeltaMinor ?? (own ? untaxed : whole),
    movedMinor: moved,
    netMinor: net,
    transfer: entry.transfer && Math.sign(whole) * Math.sign(untaxed) >= 0,
  };
}

/** The account that a deposit of this tenant belongs to; it never changes. */
export async function accountOf(tx: Tx, depositId: string): Promise<string | null> {
  const [row] = await tx.query<{ account_id: string }>(
    `select account_id from tenant.ads_deposits where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, depositId],
  );
  return row?.account_id ?? null;
}

/** What an entry writes into a row of ours. One that moved nothing only leaves its id. */
function entryPatch(row: DepositFact, entry: TransferEntry, netMinor: number | null): DepositPatch {
  if (row.transactionId !== null && row.transactionId !== entry.id) {
    throw new Error('the deposit has another entry already');
  }
  const columns = entryColumns(entry, netMinor, row.deltaMinor);
  return {
    transactionId: entry.id,
    movedMinor: columns?.movedMinor ?? null,
    netMinor: columns?.netMinor ?? null,
  };
}

/** Q41.1241 and Q41.1242: nothing goes back to `ready` from a doubt, and a certain refusal is never found. */
const ENDS: Readonly<Record<DepositFact['state'], readonly DepositFact['state'][]>> = {
  ready: ['failed'],
  sending: ['ready', 'unknown', 'done', 'failed'],
  unknown: ['done', 'failed'],
  done: ['done'],
  failed: ['done', 'failed'],
};

function mayEnd(row: DepositFact, to: DepositFact['state'], how: DepositFact['failedHow']) {
  if ((to === 'failed') !== (how !== null) || row.cause === 'loss') return false;
  // Staff settle an entry whose type is unclear: a transfer, or none. Settled stays settled.
  if (row.cause === 'outside') {
    return row.state === 'done' && (to === 'done' || (to === 'failed' && how === 'staff'));
  }
  if (row.state === 'failed') {
    if (row.failedHow === 'answer') return false;
    if (to === 'failed') return row.failedHow === 'silence' && how === 'staff';
  }
  return ENDS[row.state].includes(to);
}

export interface EndInput {
  depositId: string;
  /** The row as the caller read it. */
  from: DepositFact['state'];
  sentAt: string | null;
  to: 'ready' | 'unknown' | 'done' | 'failed';
  failedHow: DepositFact['failedHow'];
  /** Only with `done`. */
  entry: TransferEntry | null;
  netMinor: number | null;
  /** Staff: the entry of this `outside` row was a transfer. */
  isTransfer?: true;
  /** Null: the note that is there stays. */
  note: string | null;
  nextAt: string | null;
  now: string;
}

/**
 * The answer of a call, an entry of the list, silence, or a word of staff. Null: the row is no longer as the
 * caller read it, or the tenant has none with this id. `done` to `done` writes the entry's columns or
 * `isTransfer` and leaves `ended_at`; every other end sets it to now, also of a failed row that is found.
 * Throws for a step that the spec does not know.
 */
export async function endRow(tx: TenantWriteTx, input: EndInput): Promise<DepositFact | null> {
  const { depositId, to, failedHow, entry } = input;
  const now = instant(input.now);
  const accountId = await accountOf(tx, depositId);
  if (accountId === null) return null;
  const { rows, balance } = await lock(tx, accountId);
  const row = rows.find((one) => one.id === depositId);
  const sentAt = input.sentAt === null ? null : instant(input.sentAt);
  if (row === undefined || row.state !== input.from || row.sentAt !== sentAt) return null;
  if (!mayEnd(row, to, failedHow) || (entry !== null && to !== 'done')) {
    throw new Error(`a deposit does not go from ${row.state} to ${to} like this`);
  }
  const ends = to === 'done' || to === 'failed';
  const after = await writeRow(tx, depositId, {
    state: to,
    failedHow,
    nextAt: input.nextAt === null ? null : instant(input.nextAt),
    ...(row.state === 'done' && to === 'done' ? {} : { endedAt: ends ? now : null }),
    ...(entry === null ? {} : entryPatch(row, entry, input.netMinor)),
    ...(input.isTransfer && row.cause === 'outside' ? { transfer: true } : {}),
    ...(input.note === null ? {} : { note: input.note }),
  });
  await followSeen(tx, balance, row, after);
  return after;
}

/** The longest id the table takes. */
const ID_LENGTH = 100;

/**
 * Gives the entry of an `outside` transfer to a deposit of ours of the same account and direction that has
 * none; that one becomes or stays `done`. The `outside` row is `failed` by `staff` first, with the id
 * `given:<the entry's id>`, so that the entry never counts in two rows.
 */
export async function giveEntry(
  tx: TenantWriteTx,
  input: { from: string; to: string; netMinor: number | null; note: string; now: string },
): Promise<void> {
  const { note } = input;
  const now = instant(input.now);
  const accountId = await accountOf(tx, input.from);
  if (accountId === null) throw new Error('no such deposit');
  const { rows, balance } = await lock(tx, accountId);
  const from = rows.find((row) => row.id === input.from);
  const to = rows.find((row) => row.id === input.to);
  if (from === undefined || to === undefined) throw new Error('no such deposit of this account');
  const id = from.transactionId;
  const gives = from.cause === 'outside' && from.state === 'done' && from.transfer;
  const lost = to.state === 'failed' && to.failedHow !== 'answer';
  const takes = to.state === 'unknown' || to.state === 'done' || lost;
  const alike = Math.sign(from.deltaMinor) === Math.sign(to.deltaMinor);
  if (!gives || id === null || !takes || !isOwn(to) || to.transactionId !== null || !alike) {
    throw new Error('this entry cannot be given to this deposit');
  }
  const given = `given:${id}`;
  await writeRow(tx, from.id, {
    state: 'failed',
    failedHow: 'staff',
    endedAt: now,
    transactionId: given.length <= ID_LENGTH ? given : `given:${from.id}`,
    note,
  });
  const entry: TransferEntry = {
    id,
    accountId,
    deltaMinor: from.netMinor ?? from.deltaMinor,
    outOfCenterMinor: from.movedMinor ?? from.deltaMinor,
    at: from.sentAt ?? now,
    transfer: true,
  };
  const after = await writeRow(tx, to.id, {
    state: 'done',
    failedHow: null,
    nextAt: null,
    ...(to.state === 'done' ? {} : { endedAt: now }),
    ...entryPatch(to, entry, input.netMinor),
    note,
  });
  await followSeen(tx, balance, to, after);
}

export interface InsertInput {
  accountId: string;
  /** Of a loss, below 0, or of its reversal, above 0. Of `outside`, `entryColumns` of the entry decides. */
  deltaMinor: number;
  currency: string;
  cause: 'outside' | 'loss';
  /** Of `outside`, and only of it. */
  entry: TransferEntry | null;
  note: string | null;
  now: string;
}

/**
 * A finished row: `outside` from an entry that no deposit of ours explains, or a loss. Neither changes
 * `seen_minor`: whether the last reading had the money already is not known, our rows hold what came in, and
 * the next reading puts it right. An entry that moved nothing (`entryColumns` is null) makes no row: throws.
 */
export async function insertRow(tx: TenantWriteTx, input: InsertInput): Promise<DepositFact> {
  const { accountId, cause, entry, currency, note } = input;
  if ((cause === 'outside') !== (entry !== null)) {
    throw new Error('an entry belongs to a row `outside`, and to no loss');
  }
  const columns = entry
    ? entryColumns(entry, entry.deltaMinor, null)
    : { deltaMinor: num(big(input.deltaMinor)), movedMinor: null, netMinor: null, transfer: true };
  if (columns === null) throw new Error('an entry that moved nothing makes no row');
  sameCurrency(await lock(tx, accountId), currency);
  const made = await makeRow(tx, {
    accountId,
    ...columns,
    currency,
    cause,
    state: 'done',
    sentAt: entry ? instant(entry.at) : null,
    transactionId: entry?.id ?? null,
    endedAt: instant(input.now),
    note,
  });
  if (made === null) throw new Error('a finished deposit was not written');
  return made;
}
