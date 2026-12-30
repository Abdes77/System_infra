/**
 * One try to charge (track TADY, Q41.517, contract section 6): claim, invoice, payment, sync. A try
 * that fails is no debt: the charge keeps why and when the next try is, and nothing else changes.
 *
 * A try holds the charge by `lease_until` alone; `tries` says whose lease it is. When the process
 * dies the lease runs out, and the next try goes on from what Stripe has.
 */
import type { TenantDb } from '@erp/db';
import Stripe from 'stripe';
import { BillingError, createPortalLink } from '../../billing/checkout.ts';
import { lockFunding, type Reader, readFunding } from './book.ts';
import {
  type ChargeErrorCode,
  type ChargeRow,
  type ChargeState,
  chargeOf,
  isUnpaid,
  saveCharge,
  unsettledVoids,
} from './charges.ts';
import { changeFunds, type FundsDeps, fundsActor, isAccountOpen, nowOf } from './deps.ts';
import { chargeErrorOf, isFailure, nextTry } from './failure.ts';
import { ensureInvoice, isConfirmationAsked, payInvoice } from './invoice.ts';
import { syncInvoice } from './sync.ts';
import { type FundsMessage, fundsRecipients, tellFundsIn } from './tell.ts';

export interface AttemptResult {
  state: ChargeState;
  code: ChargeErrorCode | null;
  /** Where a person can go on: to correct the address, or to pay; null when there is no such page. */
  paymentUrl: string | null;
}

interface TryOptions {
  /** A person asks: the plan is not waited for. */
  asked?: boolean;
  /** The caller has just asked `isAccountOpen`; else the try asks it. */
  isOpen?: boolean;
}

/** A failed try. `cause`: Stripe's own code, for the audit row. */
interface Failure {
  code: ChargeErrorCode;
  cause: string | null;
}

/** An attempt that has not ended after this time died. */
const LEASE_MS = 10 * 60_000;

/** The message of each failure: whether a person has to do something first. */
const MESSAGE_OF: Readonly<Record<ChargeErrorCode, FundsMessage>> = {
  card_declined: 'payment_failed',
  stripe: 'payment_failed',
  action_needed: 'action_needed',
  no_card: 'action_needed',
  tax_location: 'action_needed',
};

// ---- The claim ----

/**
 * Whether the charge may be tried now. Never above what was agreed, never after a stop, and never
 * while it is unknown whether a charge that was voided has been paid.
 */
async function mayTry(db: Reader, row: ChargeRow, now: Date, asked: boolean): Promise<boolean> {
  if (!isUnpaid(row) || (row.leaseUntil !== null && row.leaseUntil > now)) return false;
  // `next_at` is the plan for the job; a person may ask at any time.
  if (!asked && (row.nextAt === null || row.nextAt > now)) return false;
  const funding = await readFunding(db);
  if (!funding?.renew || funding.agreedAt === null) return false;
  if (row.budgetMinor > (funding.agreedBudgetMinor ?? -1)) return false;
  return (await unsettledVoids(db)).length === 0;
}

/**
 * The charge with its lease, or null when it may not be tried. Whether the account is open is asked
 * outside any lock, and only for a charge that would be tried.
 */
async function claimTry(
  db: TenantDb,
  chargeId: string,
  now: Date,
  { asked, isOpen }: Required<TryOptions>,
  deps: FundsDeps,
): Promise<ChargeRow | null> {
  // First without the lock, so that a refused call writes no audit row; then again under it.
  if (!(await db.read(async (tx) => mayTry(tx, await chargeOf(tx, chargeId), now, asked)))) {
    return null;
  }
  if (!isOpen && !(await isAccountOpen(db.tenantId, deps))) return null;
  return changeFunds(db, fundsActor(), {
    action: 'advertising.funds.try_claimed',
    apply: async (tx) => {
      await lockFunding(tx);
      const row = await chargeOf(tx, chargeId);
      if (!(await mayTry(tx, row, now, asked))) return null;
      const lease = { tries: row.tries + 1, leaseUntil: new Date(now.getTime() + LEASE_MS) };
      await saveCharge(tx, chargeId, lease);
      return { ...row, ...lease };
    },
    audit: (row) => ({ chargeId, tries: row?.tries ?? null, asked }),
  });
}

// ---- The try ----

const failureOf = (error: Error): Failure => ({
  code: chargeErrorOf(error),
  cause: (error instanceof Stripe.errors.StripeError && (error.code ?? error.type)) || null,
});

/** Null: paid, void, or Stripe took the payment and has no money yet. The sync tells which. */
async function pay(
  db: TenantDb,
  charge: ChargeRow,
  deps: FundsDeps,
  asked: boolean,
): Promise<Failure | null> {
  try {
    const invoice = await ensureInvoice(db, charge, deps);
    if (invoice === 'void') return null;
    if (invoice === 'again') return { code: 'stripe', cause: 'invoice_again' };
    if (invoice.status !== 'open' && invoice.status !== 'paid') {
      return { code: 'stripe', cause: `invoice_${invoice.status}` };
    }
    // The bank's request is not repeated without the customer, also when the try before this one
    // ended without storing it.
    const mayRepeat = asked || charge.tries === 1 || invoice.status !== 'open';
    if (!mayRepeat && (await isConfirmationAsked(invoice.id, deps))) {
      return { code: 'action_needed', cause: 'asked_before' };
    }
    const outcome = await payInvoice(db, charge, deps);
    return !outcome.paid && outcome.reason === 'no_card' ? { code: 'no_card', cause: null } : null;
  } catch (error) {
    if (!isFailure(error)) throw error;
    return failureOf(error);
  }
}

/** Books what Stripe says of the charge's invoice. Without an answer the job syncs it later. */
async function syncCharge(db: TenantDb, chargeId: string, deps: FundsDeps): Promise<void> {
  const { stripeInvoiceId } = await db.read((tx) => chargeOf(tx, chargeId));
  if (stripeInvoiceId === null) return;
  try {
    await syncInvoice(stripeInvoiceId, deps);
  } catch (error) {
    if (!isFailure(error)) throw error;
  }
}

/** The plan after a try that did not pay. */
function planAfter(claimed: ChargeRow, failure: Failure | null, now: Date): Date | null {
  // The bank asked for the customer: only the customer can go on.
  if (failure?.code === 'action_needed') return null;
  // Nothing new was learned of the card, so a plan that had ended (the bank asked) stays ended.
  const isUnknown = failure === null || failure.code === 'stripe';
  return isUnknown && claimed.nextAt === null ? null : nextTry(claimed, now);
}

/**
 * Ends a try that did not pay: gives the lease back, and for a failure writes the state, the event
 * and the message in the same transaction. A charge that is paid or void by now, or that a later
 * try has claimed, is left as it is.
 */
async function endTry(
  db: TenantDb,
  claimed: ChargeRow,
  failure: Failure | null,
  deps: FundsDeps,
): Promise<void> {
  const isMine = (row: ChargeRow) => isUnpaid(row) && row.tries === claimed.tries;
  if (!isMine(await db.read((tx) => chargeOf(tx, claimed.id)))) return;
  const userIds = failure ? await fundsRecipients(db.tenantId, deps) : [];
  const code = failure?.code ?? null;
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.tried',
    apply: async (tx) => {
      await lockFunding(tx);
      if (!isMine(await chargeOf(tx, claimed.id))) return false;
      await saveCharge(tx, claimed.id, {
        leaseUntil: null,
        nextAt: planAfter(claimed, failure, nowOf(deps)),
        errorCode: code,
        // Without a card nothing was refused: the invoice waits, open.
        ...(code !== null && code !== 'no_card' && { state: 'failed' }),
      });
      if (code !== null) {
        await tellFundsIn(tx, MESSAGE_OF[code], await chargeOf(tx, claimed.id), userIds);
      }
      return true;
    },
    audit: (ended) => ({
      chargeId: claimed.id,
      tries: claimed.tries,
      ended,
      code,
      cause: failure?.cause ?? null,
    }),
    events: (ended) =>
      ended && code !== null
        ? [{ topic: 'advertising.funds.failed', payload: { chargeId: claimed.id, code } }]
        : [],
  });
}

// ---- The answer ----

/** A page of Stripe to correct the address: it lives for minutes, so it is made now, never stored. */
async function addressPage(tenantId: string, deps: FundsDeps): Promise<string | null> {
  try {
    return (await createPortalLink(tenantId, undefined, deps)).url;
  } catch (error) {
    if (isFailure(error) || error instanceof BillingError) return null;
    throw error;
  }
}

async function answerOf(db: TenantDb, chargeId: string, deps: FundsDeps): Promise<AttemptResult> {
  const row = await db.read((tx) => chargeOf(tx, chargeId));
  const { state } = row;
  if (!isUnpaid(row)) return { state, code: null, paymentUrl: null };
  const isAddress = row.errorCode === 'tax_location';
  const paymentUrl = isAddress ? await addressPage(db.tenantId, deps) : row.paymentUrl;
  return { state, code: row.errorCode, paymentUrl };
}

/**
 * Tries to charge once, when the charge may be tried: by the plan, or because a person `asked`; never
 * a workspace that is closed or does not pay its subscription.
 * Else, and also while another try runs, it only answers how the charge stands. A failure is an
 * answer, not an error; an error thrown is a fault of ours, and the lease then runs out by itself.
 */
export async function attemptCharge(
  db: TenantDb,
  chargeId: string,
  deps: FundsDeps = {},
  { asked = false, isOpen = false }: TryOptions = {},
): Promise<AttemptResult> {
  const claimed = await claimTry(db, chargeId, nowOf(deps), { asked, isOpen }, deps);
  if (claimed) {
    await deps.at?.('claimed');
    const failure = await pay(db, claimed, deps, asked);
    // After trouble at Stripe the payment may have been made all the same.
    if (failure === null || failure.code === 'stripe') await syncCharge(db, chargeId, deps);
    await endTry(db, claimed, failure, deps);
  }
  return answerOf(db, chargeId, deps);
}
