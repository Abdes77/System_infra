/**
 * The renewal (track TADY, Q41.516 and Q41.529, contract sections 8 and 17.4): the charge for a
 * month, made without a person: the budget wanted, less what will be left over by then.
 *
 * Whether one is due, and its amount, are decided in the transaction that makes it, under the lock
 * on `ads_funding`, by the charges as they stand there: a month that is covered gets no second one.
 */
import type { OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { chargeableFee } from './agreement.ts';
import { fundsAlarm } from './alarm.ts';
import {
  addDays,
  dayOf,
  daysAfter,
  daysIn,
  inForce,
  isManaged,
  lastSettledDay,
  needOf,
  renewalMedia,
  renewalMonth,
  renewalSpan,
  SETTLED_AFTER_DAYS,
} from './amounts.ts';
import {
  bookEntry,
  type FundingRow,
  ledgerOf,
  lockFunding,
  type Reader,
  readFunding,
  readMinor,
} from './book.ts';
import { type ChargeRow, everyCharge, insertCharge, isUnpaid } from './charges.ts';
import { covers, paidDays } from './coverage.ts';
import { changeFunds, type FundsDeps, fundsActor } from './deps.ts';
import { feeOfTenant } from './fee.ts';
import { markVoid } from './invoice.ts';
import { shareView } from './share.ts';
import { fundsRecipients, tellFundsIn } from './tell.ts';

/** The spending booked of one day of one account; a day booked with 0 is one too. */
interface BookedDay {
  accountId: string;
  /** `YYYY-MM-DD` */
  day: string;
  spendMinor: number;
}

export interface RenewalInput {
  /** The month (`YYYY-MM`) to pay for: the present or the next one. */
  month: string;
  /** The fee that holds now, read before the transaction; the one agreed to is used when lower. */
  feeBp: number;
}

/** What `renewIn` did. The caller writes the events and, after the commit, settles the voids. */
export interface Renewal {
  charge: ChargeRow;
  events: OutboxEvent[];
  /** The unpaid charges it replaces. */
  voided: string[];
}

// ---- Whether one is due ----

/** Whether a renewal or a first charge that is not void, paid or not, is for this month. */
export const monthCovered = (
  charges: readonly Pick<ChargeRow, 'purpose' | 'state' | 'period' | 'throughMonth'>[],
  month: string,
): boolean => charges.some((charge) => charge.state !== 'void' && covers(charge, month));

/** The funding of a tenant that is renewed: everything a charge needs is there. */
type Renewable = FundingRow & { wantedMinor: number; currency: string };

/** Whether money may be collected again: it goes on, a budget holds, and a person agreed to it. */
function isRenewable(funding: FundingRow, now: Date): funding is Renewable {
  const { renew, wantedMinor, currency, agreedAt, agreedFeeBp } = funding;
  if (!renew || agreedAt === null || agreedFeeBp === null) return false;
  return inForce(funding, now) !== null && wantedMinor !== null && currency !== null;
}

/** An unpaid first charge comes before every renewal: without it nothing was ever paid. */
const mayFollow = (charges: readonly ChargeRow[], month: string): boolean =>
  !charges.some((charge) => charge.purpose === 'first' && isUnpaid(charge)) &&
  !monthCovered(charges, month);

/** The funding of a tenant whose month is to be renewed now; null when it is not. */
async function dueFunding(db: Reader, month: string, now: Date): Promise<Renewable | null> {
  const funding = await readFunding(db);
  if (!funding || !isRenewable(funding, now)) return null;
  return mayFollow(await everyCharge(db), month) ? funding : null;
}

// ---- What it costs ----

/** The days that were booked, by account; a `shared` row, with a day or not, is none. */
async function bookedDays(db: Reader, since: string): Promise<BookedDay[]> {
  const rows = await db.query(
    `select account_id as "accountId", day::text as "day",
        (-sum(media_minor))::text as "spend"
      from tenant.ads_funds
      where tenant_id = $1::uuid and kind in ('spent', 'corrected') and account_id is not null
        and day >= $2::date
      group by account_id, day order by day`,
    [db.tenantId, since],
  );
  return rows.map(({ accountId, day, spend }) => ({
    accountId: accountId as string,
    day: day as string,
    spendMinor: readMinor(spend),
  }));
}

/** The media of the renewal of `month`, by what is booked under the lock. */
async function mediaOf(
  tx: TenantWriteTx,
  funding: Renewable,
  charges: readonly ChargeRow[],
  month: string,
  now: Date,
): Promise<number> {
  // The present order began with the newest first charge whose money came, void or not.
  const first = charges.findLast(
    ({ purpose, state, paidAt }) => purpose === 'first' && (state === 'paid' || paidAt !== null),
  );
  const began = first ? dayOf(first.paidAt ?? first.createdAt) : null;
  const { payDays, until } = renewalSpan(month, began, now);

  const booked = await bookedDays(tx, addDays(dayOf(now), -SETTLED_AFTER_DAYS));
  // By day, so the last one of an account stays.
  const lastDays = [...new Map(booked.map(({ accountId, day }) => [accountId, day])).values()];
  const settled = lastSettledDay(lastDays, began, now);
  const needMinor = needOf({
    inForceMinor: inForce(funding, now) ?? 0,
    monthDays: daysIn(until.slice(0, 7)),
    openDays: daysAfter(settled, until),
    bookedMinor: booked
      .filter(({ day }) => day > settled && day <= until)
      .reduce((sum, { spendMinor }) => sum + spendMinor, 0),
    ...(await shareView(tx, now)),
    isManaged: isManaged(lastDays, first ? dayOf(first.createdAt) : null, now),
    isMonthPaid: (await paidDays(tx, month, now)).days > 0,
  });
  return renewalMedia({
    wantedMinor: funding.wantedMinor,
    leftMinor: (await ledgerOf(tx)).leftMinor,
    needMinor,
    payDays,
    monthDays: daysIn(month),
  });
}

// ---- Making it ----

/**
 * Makes the renewal of a month in the caller's transaction and voids the unpaid charge it replaces.
 * Null, with nothing written, when the month is covered or nothing may be collected. This is the
 * only way a renewal is made.
 */
export async function renewIn(
  tx: TenantWriteTx,
  { month, feeBp }: RenewalInput,
  now: Date,
): Promise<Renewal | null> {
  const funding = await lockFunding(tx);
  const chargedBp = chargeableFee(funding, feeBp);
  if (chargedBp === null || !isRenewable(funding, now)) return null;
  const charges = await everyCharge(tx);
  if (!mayFollow(charges, month)) return null;

  const voided = charges.filter(isUnpaid).map(({ id }) => id);
  for (const id of voided) await markVoid(tx, id, now);
  const { charge, events } = await insertCharge(
    tx,
    {
      purpose: 'renewal',
      month,
      throughMonth: month,
      budgetMinor: funding.wantedMinor,
      mediaMinor: await mediaOf(tx, funding, charges, month, now),
      feeBp: chargedBp,
      currency: funding.currency,
    },
    now,
  );
  return { charge, events, voided };
}

/**
 * Nobody says any more what our fee is, so nothing can be charged: staff are told once for the
 * month. A row of 0 in the ledger remembers it; it changes no total.
 */
async function noteMissingFee(db: TenantDb, month: string, currency: string): Promise<void> {
  const sourceKey = `fee_missing:${month}`;
  const isNoted = await db.read((tx) =>
    tx.query('select 1 from tenant.ads_funds where tenant_id = $1::uuid and source_key = $2', [
      tx.tenantId,
      sourceKey,
    ]),
  );
  if (isNoted.length > 0) return;
  const booked = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.fee_missing',
    apply: (tx) =>
      bookEntry(tx, {
        sourceKey,
        kind: 'adjusted',
        mediaMinor: 0,
        feeMinor: 0,
        taxMinor: 0,
        currency,
        accountId: null,
        day: null,
        chargeId: null,
        note: 'fee_missing',
      }),
    audit: () => ({ month }),
  });
  if (booked.length > 0) await fundsAlarm({ code: 'fee_missing', tenantId: db.tenantId });
}

/**
 * Makes the renewal that is due now, if one is, and answers its charge; it tries nothing. One of 0
 * is paid at once, and since no invoice will ever say so, the administrators are told here, in the
 * same change.
 */
export async function makeRenewal(
  db: TenantDb,
  now: Date,
  deps: FundsDeps = {},
): Promise<ChargeRow | null> {
  const month = renewalMonth(now);
  // First without the lock, so that a run with nothing to do writes no audit row.
  const due = await db.read((tx) => dueFunding(tx, month, now));
  if (!due) return null;
  const fee = await feeOfTenant(db, deps);
  if (!fee) {
    await noteMissingFee(db, month, due.currency);
    return null;
  }
  const userIds = await fundsRecipients(db.tenantId, deps);
  const made = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.renewal_made',
    apply: async (tx) => {
      const renewal = await renewIn(tx, { month, feeBp: fee.feeBp }, now);
      if (renewal?.charge.state === 'paid')
        await tellFundsIn(tx, 'renewed', renewal.charge, userIds);
      return renewal;
    },
    audit: (renewal) => ({
      month,
      chargeId: renewal?.charge.id ?? null,
      voided: renewal?.voided ?? [],
    }),
    events: (renewal) => renewal?.events ?? [],
  });
  if (made && made.voided.length > 0) await deps.at?.('void_marked');
  return made?.charge ?? null;
}
