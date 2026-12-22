/**
 * A person sets the monthly budget (track TADY, Q41.514, Q41.515, contract section 9): first charge,
 * raise or lower.
 *
 * One transaction decides: what is replaced becomes void, the agreement is written and the new
 * charge is made. Only then Stripe is told of the voids, and only when it has answered is a card
 * charged: a replaced charge that was paid meanwhile makes the new one cheaper (`syncInvoice`), so
 * two charges of one tenant can never both be paid in full.
 */
import type { Actor, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { stripeClient } from '../../billing/stripe.ts';
import { type AgreementChange, recordAgreement } from './agreement.ts';
import { firstCost, inForce, monthOf, nextMonth, raiseCost } from './amounts.ts';
import { attemptCharge } from './attempt.ts';
import {
  type FundingRow,
  ledgerOf,
  lockFunding,
  type Reader,
  readFunding,
  readMinor,
  saveFunding,
} from './book.ts';
import {
  type ChargeRow,
  insertCharge,
  readCharge,
  unpaidCharges,
  unsettledVoids,
} from './charges.ts';
import { FUNDS_CURRENCIES, floorOf } from './currencies.ts';
import { fundsCustomer } from './customer.ts';
import { changeFunds, type FundsDeps, FundsError, fundsOn } from './deps.ts';
import { isFailure } from './failure.ts';
import { feeOf, feeOfTenant } from './fee.ts';
import { invoiceAt, markVoid, settleVoid } from './invoice.ts';
import { syncInvoice } from './sync.ts';

export interface BudgetInput {
  /** The monthly budget, without fee and tax. */
  budgetMinor: number;
  /** Upper case. */
  currency: string;
}

export type SetBudgetResult =
  | {
      ok: true;
      /** The budget holds: its charge is paid, or nothing had to be charged. */
      paid: boolean;
      /** Media and fee, with the tax once Stripe has worked it out. */
      chargeMinor: number;
      /** Where the customer can go on; null when there is nothing to do there. */
      paymentUrl: string | null;
    }
  | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' };

/** What the transaction decided. */
interface Decision {
  /** The charge this budget waits for; null when nothing has to be charged. */
  chargeId: string | null;
  voided: string[];
  agreement: AgreementChange;
  events: OutboxEvent[];
}

/** Undoes the transaction: the money of the tenant is in another currency. */
class OtherCurrency extends Error {}

// ---- What is there ----

/** Whether what the tenant has, or may still pay, is in this currency. */
async function isInCurrency(
  db: Reader,
  funding: FundingRow | null,
  currency: string,
): Promise<boolean> {
  const unfinished = [...(await unpaidCharges(db)), ...(await unsettledVoids(db))];
  const used = [(await ledgerOf(db)).currency, ...unfinished.map((charge) => charge.currency)];
  // A budget can be in force with nothing in the ledger: its charge was under the floor.
  if (funding && funding.budgetMinor !== null) used.push(funding.currency);
  return used.every((other) => other === null || other === currency);
}

/**
 * The charges that were paid for, newest first. A void charge counts when its money came
 * in; a void renewal does not, as it changed no budget.
 */
const PAID_BUDGETS = `select budget_minor as "budget", purpose = 'raise' and media_minor = 0 as "isZero"
  from tenant.ads_charges c
  where tenant_id = $1::uuid
    and (state = 'paid' or (state = 'void' and purpose <> 'renewal' and exists (
      select 1 from tenant.ads_funds f
        where f.tenant_id = c.tenant_id and f.charge_id = c.id and f.kind = 'received')))`;
const NEWEST_FIRST = 'order by created_at desc, id desc';

/**
 * What was paid for this month and the next, at most the budgets that hold. A raise under the floor
 * holds without a payment, so the next raise counts from the budget before it: many small ones do
 * not add up to a budget nobody paid. A raise of 0 can also be one that the money of a replaced
 * charge covered; what it added then costs more than the floor, and it is not charged again.
 */
async function paidBudgets(
  tx: TenantWriteTx,
  funding: FundingRow,
  { present, feeBp, currency }: { present: number; feeBp: number; currency: string },
  now: Date,
) {
  const month = monthOf(now);
  const isUnderFloor = (media: number) => media + feeOf(media, feeBp) < floorOf(currency);
  const paidOf = async (
    where: string,
    limit: string,
    holds: number,
    costOf: (paidMinor: number) => number,
  ): Promise<number | null> => {
    const rows = await tx.query(`${PAID_BUDGETS} and ${where} ${NEWEST_FIRST}`, [
      tx.tenantId,
      limit,
    ]);
    const newest = rows.findIndex(({ isZero }) => isZero !== true);
    if (newest < 0) return null;
    let paidMinor = holds;
    for (const { budget } of rows.slice(0, newest + 1)) {
      const before = Math.min(readMinor(budget), holds);
      if (!isUnderFloor(costOf(before))) break;
      paidMinor = before;
    }
    return paidMinor;
  };
  const nextHolds = isAhead(funding, now) ? (funding.nextBudgetMinor ?? present) : present;
  const restCost = (presentMinor: number) =>
    raiseCost(present, { presentMinor, nextMinor: null }, now).mediaMinor;
  return {
    // A renewal paid ahead says nothing about this month.
    presentMinor:
      (await paidOf("(purpose <> 'renewal' or through_month <= $2)", month, present, restCost)) ??
      present,
    nextMinor: await paidOf(
      'through_month >= $2',
      nextMonth(month),
      nextHolds,
      (paidMinor) => nextHolds - paidMinor,
    ),
  };
}

/** Whether another budget is paid for a month that has not begun. */
const isAhead = ({ nextFrom }: FundingRow, now: Date): boolean =>
  nextFrom !== null && nextFrom > monthOf(now);

/** The budgets that hold, none above the new one; a next one that is no other is dropped. */
function loweredTo(budgetMinor: number, funding: FundingRow, now: Date): Partial<FundingRow> {
  const lower = (minor: number | null) => (minor === null ? null : Math.min(minor, budgetMinor));
  const present = lower(inForce(funding, now));
  const next = isAhead(funding, now) ? lower(funding.nextBudgetMinor) : null;
  const isOther = next !== null && next !== present;
  return {
    budgetMinor: present,
    nextBudgetMinor: isOther ? next : null,
    nextFrom: isOther ? funding.nextFrom : null,
  };
}

// ---- The transaction ----

/**
 * Whether an unpaid charge is just what is asked for now, so that it is tried again. One with a
 * higher fee than the one agreed to now is not, nor a first charge or raise of an earlier month,
 * whose amount is for days that have passed.
 */
function isAskedFor(
  charge: ChargeRow,
  { budgetMinor, feeBp, isFirst }: { budgetMinor: number; feeBp: number; isFirst: boolean },
  now: Date,
): boolean {
  const { purpose, period, throughMonth } = charge;
  const month = monthOf(now);
  return (
    charge.budgetMinor === budgetMinor &&
    charge.feeBp <= feeBp &&
    (purpose === 'first') === isFirst &&
    (purpose === 'renewal' ? throughMonth >= month : period.slice(0, 7) === month)
  );
}

async function decide(
  tx: TenantWriteTx,
  actor: Actor,
  { budgetMinor, currency, feeBp }: BudgetInput & { feeBp: number },
  now: Date,
): Promise<Decision> {
  const funding = await lockFunding(tx);
  if (!(await isInCurrency(tx, funding, currency))) throw new OtherCurrency();
  const present = funding.renew ? inForce(funding, now) : null;
  const isFirst = present === null;

  const unpaid = await unpaidCharges(tx);
  const kept = unpaid.find((charge) => isAskedFor(charge, { budgetMinor, feeBp, isFirst }, now));
  const voided = unpaid.filter((charge) => charge !== kept).map(({ id }) => id);
  for (const id of voided) await markVoid(tx, id, now);

  const agreement = await recordAgreement(tx, actor, { feeBp, budgetMinor }, now);
  await saveFunding(tx, {
    ...loweredTo(budgetMinor, funding, now),
    wantedMinor: budgetMinor,
    currency,
    renew: true,
    refundAfter: null,
    stoppedAt: null,
  });
  const decision = { voided, agreement };
  if (kept) return { ...decision, chargeId: kept.id, events: [] };
  if (present !== null && budgetMinor <= present) {
    return { ...decision, chargeId: null, events: [] };
  }

  const cost =
    present === null
      ? firstCost(budgetMinor, (await ledgerOf(tx)).leftMinor, now)
      : raiseCost(
          budgetMinor,
          await paidBudgets(tx, funding, { present, feeBp, currency }, now),
          now,
        );
  const { charge, events } = await insertCharge(
    tx,
    {
      ...cost,
      purpose: isFirst ? 'first' : 'raise',
      month: monthOf(now),
      budgetMinor,
      feeBp,
      currency,
    },
    now,
  );
  return { ...decision, chargeId: charge.id, events };
}

// ---- Stripe ----

/**
 * Tells Stripe of every void it does not know of, also one an earlier call left behind, and counts
 * the money of one that was paid. False when Stripe did not answer: the job goes on with it.
 */
async function settleVoids(db: TenantDb, deps: FundsDeps): Promise<boolean> {
  try {
    for (const { id, stripeInvoiceId } of await db.read(unsettledVoids)) {
      const settled = await settleVoid(db, id, deps);
      if (settled === 'paid' && stripeInvoiceId) await syncInvoice(stripeInvoiceId, deps);
    }
    return true;
  } catch (error) {
    if (!isFailure(error)) throw error;
    return false;
  }
}

/** Media and fee, and the tax as soon as the invoice is finalised. */
async function owedOf(charge: ChargeRow, deps: FundsDeps): Promise<number> {
  const { mediaMinor, feeMinor, taxMinor, stripeInvoiceId } = charge;
  if (taxMinor === null && stripeInvoiceId !== null) {
    try {
      const invoice = await invoiceAt(deps.stripe ?? stripeClient(), stripeInvoiceId);
      if (invoice && invoice.status !== 'draft') return invoice.total;
    } catch (error) {
      if (!isFailure(error)) throw error;
    }
  }
  return mediaMinor + feeMinor + (taxMinor ?? 0);
}

/** How the budget stands after the try. Another call may have changed it meanwhile. */
async function answerOf(
  db: TenantDb,
  budgetMinor: number,
  { chargeId, paymentUrl }: { chargeId: string | null; paymentUrl: string | null },
  deps: FundsDeps,
): Promise<SetBudgetResult> {
  const { funding, charge, unpaid } = await db.read(async (tx) => ({
    funding: await readFunding(tx),
    charge: chargeId === null ? null : await readCharge(tx, chargeId),
    unpaid: (await unpaidCharges(tx))[0],
  }));
  // The charge tried may be that of another call, for another budget.
  if (charge?.state === 'paid' && charge.budgetMinor === budgetMinor) {
    return { ok: true, paid: true, chargeMinor: await owedOf(charge, deps), paymentUrl: null };
  }
  if (unpaid && funding?.wantedMinor === budgetMinor) {
    return {
      ok: true,
      paid: false,
      chargeMinor: await owedOf(unpaid, deps),
      paymentUrl: unpaid.id === chargeId ? paymentUrl : unpaid.paymentUrl,
    };
  }
  // Nothing is due for this budget: it holds, or it was replaced or ended by somebody else.
  const held = (funding && inForce(funding, deps.now?.() ?? new Date())) ?? 0;
  return { ok: true, paid: held >= budgetMinor, chargeMinor: 0, paymentUrl: null };
}

/**
 * Starts the monthly collection or changes its budget. A higher budget holds only when it is paid, a
 * lower one at once. The same call again tries the same charge again. Throws `FundsError` for a call
 * the caller should not have made.
 */
export async function setBudget(
  db: TenantDb,
  actor: Actor,
  { budgetMinor, currency }: BudgetInput,
  deps: FundsDeps = {},
): Promise<SetBudgetResult> {
  if (!(await fundsOn(db.tenantId, deps))) throw new FundsError('feature_off');
  if (!actor.userId || actor.staffId) throw new FundsError('agreement_missing');
  if (!Number.isSafeInteger(budgetMinor) || budgetMinor <= 0) throw new FundsError('bad_input');
  const isUsable =
    FUNDS_CURRENCIES.has(currency) &&
    (await db.read(async (tx) => isInCurrency(tx, await readFunding(tx), currency)));
  if (!isUsable) return { ok: false, reason: 'currency' };
  const fee = await feeOfTenant(db, deps);
  if (!fee) return { ok: false, reason: 'fee_not_set' };
  if (!(await fundsCustomer(db.tenantId, deps))) return { ok: false, reason: 'no_customer' };

  const now = deps.now?.() ?? new Date();
  let decision: Decision;
  try {
    decision = await changeFunds(db, actor, {
      action: 'advertising.funds.budget_set',
      apply: (tx) => decide(tx, actor, { budgetMinor, currency, feeBp: fee.feeBp }, now),
      audit: ({ agreement, chargeId, voided }) => ({
        changes: { ...agreement },
        currency,
        chargeId,
        voided,
      }),
      events: ({ events }) => events,
    });
  } catch (error) {
    // Another call began in its own currency since the check above.
    if (error instanceof OtherCurrency) return { ok: false, reason: 'currency' };
    throw error;
  }
  if (decision.voided.length > 0) await deps.at?.('void_marked');

  if (!(await settleVoids(db, deps))) {
    const [unpaid] = await db.read((tx) => unpaidCharges(tx));
    const chargeMinor = unpaid ? unpaid.mediaMinor + unpaid.feeMinor : 0;
    return { ok: true, paid: false, chargeMinor, paymentUrl: null };
  }
  // As it is now: money of a replaced charge may have put a cheaper one in its place.
  const [due] = await db.read((tx) => unpaidCharges(tx));
  const tried = due && (await attemptCharge(db, due.id, deps, { asked: true }));
  return answerOf(
    db,
    budgetMinor,
    { chargeId: due?.id ?? decision.chargeId, paymentUrl: tried?.paymentUrl ?? null },
    deps,
  );
}
