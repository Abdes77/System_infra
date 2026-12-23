/**
 * What track TADS may do with the prepaid money (track TADY, Q41.523, contract section 9). The words
 * of the interface are in `../funds-port.ts`, the same in both tracks; what they leave open is here.
 */
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { type FundsPort, registerFundsPort } from '../funds-port.ts';
import { chargeableFee } from './agreement.ts';
import { inForce, monthOf, nextMonth } from './amounts.ts';
import { ledgerOf, type Reader, readFunding } from './book.ts';
import { changeFunds, type FundsDeps } from './deps.ts';
import { feeOf, feeOfTenant } from './fee.ts';
import { setBudget, settleVoids } from './set-budget.ts';
import { bookSpend } from './spend.ts';
import { windDown } from './stop.ts';

/** A renewal is made this many days before its month begins (Q41.516). */
const RENEWAL_DAYS_BEFORE = 5;

const timeOf = (deps: FundsDeps): Date => deps.now?.() ?? new Date();

/**
 * The monthly budget that holds now, null when none does. This alone says what holds: `paid` of
 * `setBudget` does not, since a renewal of a higher budget that is tried again answers `paid: true`
 * while this month still has the lower one.
 */
export async function budgetInForce(
  tx: Reader,
  now: Date = new Date(),
): Promise<{ budgetMinor: number; currency: string } | null> {
  const funding = await readFunding(tx);
  const budgetMinor = funding && inForce(funding, now);
  if (budgetMinor === null || !funding?.currency) return null;
  return { budgetMinor, currency: funding.currency };
}

/**
 * `receivedMinor` is `ledgerView`'s: everything but `spent` and `corrected`; a `shared` row lowers
 * it. The comment in the interface names only the kinds that existed when both tracks copied it.
 *
 * What lead finding may still use is not taken off here: TADS subtracts `openMinor` of the share
 * port itself, and a second time would count it twice (contract section 17.5).
 */
async function view(tx: TenantWriteTx): ReturnType<FundsPort['view']> {
  // In a statement of its own, so that the totals show what a booking before it committed. Without
  // a funding row there is no ledger row either.
  await tx.query('select 1 from tenant.ads_funding where tenant_id = $1::uuid for share', [
    tx.tenantId,
  ]);
  const { receivedMinor, currency } = await ledgerOf(tx);
  return currency === null ? null : { receivedMinor, currency };
}

/** The last month that has a charge of its own, paid or not; null when none has. */
async function lastMonth(db: Reader): Promise<string | null> {
  const [row] = await db.query(
    `select max(through_month) as month from tenant.ads_charges
      where tenant_id = $1::uuid and purpose in ('first', 'renewal') and state <> 'void'`,
    [db.tenantId],
  );
  return (row?.month as string | null | undefined) ?? null;
}

/** The day (UTC) on which the renewal after `covered` is made; today when that day has passed. */
function renewalDay(covered: string | null, now: Date): string {
  const present = monthOf(now);
  const month = covered !== null && covered >= present ? nextMonth(covered) : present;
  const day = new Date(`${month}-01T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - RENEWAL_DAYS_BEFORE);
  return new Date(Math.max(day.getTime(), now.getTime())).toISOString().slice(0, 10);
}

/**
 * The money of the tenant as a page shows it; null only when no fee is set. `feeBp` is the fee an
 * order made now would agree to, and `feeMinor` is by it. The next charge is by the fee it will
 * use, which is lower when the tenant agreed to less. It is the most that charge can be: what is
 * left over by then makes it cheaper, and nobody knows that before the day.
 */
export async function fundsSummary(
  db: TenantDb,
  deps: FundsDeps = {},
): ReturnType<FundsPort['summary']> {
  const fee = await feeOfTenant(db, deps);
  if (!fee) return null;
  const { feeBp } = fee;
  const { funding, leftMinor, covered } = await db.read(async (tx) => ({
    funding: await readFunding(tx),
    leftMinor: (await ledgerOf(tx)).leftMinor,
    covered: await lastMonth(tx),
  }));
  const wantedMinor = funding?.wantedMinor ?? 0;
  const chargedBp = funding?.renew ? chargeableFee(funding, feeBp) : null;
  return {
    leftMinor,
    feeMinor: feeOf(wantedMinor, feeBp),
    feeBp,
    nextChargeOn: chargedBp === null ? null : renewalDay(covered, timeOf(deps)),
    nextChargeMinor: chargedBp === null ? 0 : wantedMinor + feeOf(wantedMinor, chargedBp),
  };
}

/** Makes the port. It asks for nothing until a member is called. */
export function createFundsPort(deps: FundsDeps = {}): FundsPort {
  return {
    view,
    // `paid` is no word on the budget that holds now: read `budgetInForce`. Throws `FundsError` for
    // a call that should not have been made, and `RangeError` or `LedgerError` for a budget whose
    // amounts pass the safe integers; the ceiling is TADS's check.
    setBudget: (db, actor, input) => setBudget(db, actor, input, deps),
    summary: (db) => fundsSummary(db, deps),
    // Collection has ended once this is committed. When Stripe is silent the void stays unsettled,
    // as after `setBudget`, and is settled later.
    async stop(db, actor, { refundNow }) {
      await changeFunds(db, actor, {
        action: 'advertising.funds.stopped',
        apply: (tx) => windDown(tx, timeOf(deps), refundNow ? 7 : 30),
        audit: () => ({ refundNow }),
        events: (events) => events,
      });
      await settleVoids(db, deps);
    },
    bookSpend,
  };
}

const port = createFundsPort();

/**
 * Registers the port of this process; safe to repeat. Called when an app or the worker starts: it
 * makes no client, reads no variable and never throws, so no start can fail because of it.
 */
export function startFundsPort(): void {
  registerFundsPort(port);
}
