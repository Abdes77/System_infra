/**
 * Booking the settled spending of an advertising account's day (track TADY, Q41.505), and whether
 * spending of a tenant may still come (contract section 13). The rows of a day are found by account
 * and day, so the same total twice writes nothing.
 */
import type { TenantWriteTx } from '@erp/db';
import { addDays, DAY_MS, dayOf, SETTLED_AFTER_DAYS } from './amounts.ts';
import { bookEntry, lockFunding, type Reader, readFunding, readMinor } from './book.ts';
import { planSpend } from './ledger.ts';
import type { SpendInput, SpendState } from './types.ts';

// The `absorbed` rows of the day carry its account and day too, and are no spending.
const BOOKED = `select count(*)::int as "rows", -coalesce(sum(media_minor), 0) as "booked",
    min(currency) as "currency"
  from tenant.ads_funds
  where tenant_id = $1::uuid and account_id = $2 and day = $3::date
    and kind in ('spent', 'corrected')`;

async function readBooked(tx: TenantWriteTx, { accountId, day }: SpendInput): Promise<SpendState> {
  const [row] = await tx.query(BOOKED, [tx.tenantId, accountId, day]);
  if (!row) throw new Error('advertising funds: what is booked of the day is missing');
  return {
    rows: Number(row.rows),
    bookedMinor: readMinor(row.booked),
    currency: row.currency as string | null,
  };
}

/**
 * Books the settled total of one account's day inside the caller's transaction: the first time as
 * `spent`, also 0, later only the difference as `corrected`. Another currency throws `LedgerError`.
 */
export async function bookSpend(tx: TenantWriteTx, input: SpendInput): Promise<void> {
  // Before reading what is booked: two totals of one day at the same moment would both be first.
  await lockFunding(tx);
  const entry = planSpend(await readBooked(tx, input), input);
  if (entry) await bookEntry(tx, entry);
}

// ---- Whether some may still come ----

/**
 * How far the clocks of an account can be ahead of UTC (Line Islands). A day of the ledger is a day
 * in the account's own zone, which this track does not know.
 */
const FARTHEST_AHEAD_MS = 14 * 3_600_000;

/**
 * The latest day it can have been for an account at the stop, wherever it is. Once it is booked, no
 * spending made before the stop is missing. Behind UTC it is a day after the stop, booked with 0.
 */
export const lastDayOfStop = (stoppedAt: Date): string =>
  dayOf(new Date(stoppedAt.getTime() + FARTHEST_AHEAD_MS));

/** Spending of a day is known at the earliest so long after a stop. */
const SETTLING_DAYS = 7;

/** The last day booked for an account, also with 0. */
export interface LastDay {
  accountId: string;
  /** `YYYY-MM-DD` */
  day: string;
}

export interface SpendFacts {
  stoppedAt: Date | null;
  /** Whether the ledger has a `received` row. */
  everReceived: boolean;
  lastDays: readonly LastDay[];
}

/** The oldest day still looked at: an account that was silent for longer has no days to come. */
const oldestDay = (now: Date): string => addDays(dayOf(now), -SETTLED_AFTER_DAYS);

/**
 * Whether spending may still be booked, so that nothing may be paid back yet: the tenant is not
 * stopped, or not for 7 days, or a day up to the last one of the stop (`lastDayOfStop`) is
 * missing for one of its accounts. Over at the latest 35 days after the stop; never so when no money was received.
 */
export function spendOpen({ stoppedAt, everReceived, lastDays }: SpendFacts, now: Date): boolean {
  if (!everReceived) return false;
  const since = stoppedAt ? now.getTime() - stoppedAt.getTime() : 0;
  if (!stoppedAt || since < SETTLING_DAYS * DAY_MS) return true;
  if (since >= SETTLED_AFTER_DAYS * DAY_MS) return false;
  const stopDay = lastDayOfStop(stoppedAt);
  return lastDays.some(({ day }) => day >= oldestDay(now) && day < stopDay);
}

/**
 * The last booked day of each account that has one in the last 35 days. What lead finding used
 * (`shared`) is no day of an account.
 */
export async function lastDays(db: Reader, now: Date): Promise<LastDay[]> {
  return db.query<LastDay & Record<string, unknown>>(
    `select account_id as "accountId", max(day)::text as "day" from tenant.ads_funds
      where tenant_id = $1::uuid and kind in ('spent', 'corrected') and account_id is not null
        and day >= $2::date
      group by account_id order by account_id`,
    [db.tenantId, oldestDay(now)],
  );
}

/** `spendOpen` for the tenant as it stands. */
export async function isSpendOpen(db: Reader, now: Date): Promise<boolean> {
  const received = await db.query(
    `select 1 from tenant.ads_funds where tenant_id = $1::uuid and kind = 'received' limit 1`,
    [db.tenantId],
  );
  const stoppedAt = (await readFunding(db))?.stoppedAt ?? null;
  const everReceived = received.length > 0;
  return spendOpen({ stoppedAt, everReceived, lastDays: await lastDays(db, now) }, now);
}
