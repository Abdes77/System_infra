// Opening a pay address (autobuild/SPEC.md Q45.904): the payment of the token, and for one that
// has no page yet the page at the provider, made exactly once.
//
// The request to the provider is made of the stored row alone and carries the payment id as its
// idempotency key, so whoever repeats it (a double click, the next visit after a killed process)
// gets the same page. The browser is sent there only after the page is stored, and what is stored
// is decided under the payment's lock when the provider has answered: a payment that ended
// meanwhile sends nobody there. The provider keeps a key for 24 hours; an address makes a page for
// one (`pay_until`).
import { type Actor, commitChange, getTenantDb, type Row, type TenantWriteTx } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import { PaymentProviderError } from './errors.ts';
import type { PayPageCase } from './pay-page.ts';
import { isPayToken, payTokenHash } from './pay-token.ts';
import { PAY_PATH, startingAccount } from './prepare.ts';
import { type CheckoutInput, paymentProvider } from './provider/index.ts';
import {
  lockPayment,
  type PaymentAlarmCode,
  pageEnd,
  paymentAlarm,
  reportPaymentAlarm,
} from './rows.ts';
import type { PaymentState } from './types.ts';

/** How the route is named wherever it is told of: the token never leaves it (Q45.908). */
export const PAY_ROUTE = `${PAY_PATH}/:token`;

/** Where an opened address leads: to the page at the provider, or to a sentence and the way back. */
type Destination =
  | { kind: 'redirect'; location: string }
  | { kind: 'page'; why: Exclude<PayPageCase, 'busy'>; cancelUrl: string };

/** What an opened address answers; `not_found` says nothing of why. */
export type OpenedPayment = { kind: 'not_found' } | Destination;

export interface OpenPaymentOptions {
  requestId: string;
  /** Where alarms go; default `reportError`. */
  report?: ErrorReporter;
}

interface StoredPayment extends Row {
  id: string;
  account_id: string;
  currency: string;
  lines: CheckoutInput['lines'];
  email: string | null;
  automatic_tax: boolean;
  success_url: string;
  cancel_url: string;
  pay_until: Date;
  session_id: string | null;
  session_url: string | null;
  state: PaymentState;
}

const redirect = (location: string): Destination => ({ kind: 'redirect', location });
const sentence = (
  p: StoredPayment,
  why: Extract<Destination, { kind: 'page' }>['why'],
): Destination => ({ kind: 'page', why, cancelUrl: p.cancel_url });

/** Where a payment leads by what is stored; null: it is started and has no page. */
function destination(p: StoredPayment): Destination | null {
  if (p.state !== 'started') return sentence(p, p.state);
  return p.session_url === null ? null : redirect(p.session_url);
}

/** The payment of a token of this tenant, and whether the time of its address is over. */
async function paymentOfToken(
  tenantId: string,
  token: string,
): Promise<(StoredPayment & { too_late: boolean }) | null> {
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<StoredPayment & { too_late: boolean }>(
      `select *, pay_until <= now() as too_late from tenant.payments
        where tenant_id = $1::uuid and pay_token_hash = $2`,
      [tx.tenantId, payTokenHash(token)],
    ),
  );
  return row ?? null;
}

// ---- storing what the provider answered ----

interface Step {
  to: Destination;
  /** What was written. */
  wrote: 'opened' | PaymentAlarmCode;
}

/** Thrown by a change that has nothing to write, so that it leaves no audit row and no event. */
class NothingToWrite extends Error {
  constructor(readonly to: Destination) {
    super('nothing to write');
  }
}

/**
 * Decides on the payment under its lock and stores that in one change; answers where the address
 * leads.
 */
async function decided(
  tenantId: string,
  paymentId: string,
  options: OpenPaymentOptions,
  decide: (tx: TenantWriteTx, p: StoredPayment) => Promise<Step>,
): Promise<Destination> {
  const { requestId } = options;
  const actor: Actor = { userId: null, staffId: null, requestId };
  let step: Step;
  try {
    step = await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'payments.open',
      object: { kind: 'payment', id: paymentId },
      // Whoever holds the address may open it: `paymentOfToken` found the payment by its token.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => decide(tx, (await lockPayment(tx, paymentId)) as StoredPayment),
      audit: ({ wrote }) => ({ outcome: wrote }),
      events: ({ wrote }) => [
        {
          topic: wrote === 'opened' ? 'payments.opened' : 'payments.alarm',
          payload: { paymentId, outcome: wrote },
        },
      ],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return error.to;
    throw error;
  }
  if (step.wrote !== 'opened') {
    await reportPaymentAlarm({ tenantId, paymentId, code: step.wrote, requestId }, options.report);
  }
  return step.to;
}

/** Raises an alarm of the payment, once, and leads to `to`. */
async function alarmed(
  tx: TenantWriteTx,
  p: StoredPayment,
  code: PaymentAlarmCode,
  to: Destination,
): Promise<Step> {
  if (!(await paymentAlarm(tx, p.id, code))) throw new NothingToWrite(to);
  return { to, wrote: code };
}

/** Stores the page of a payment, once; one that was paid or expired meanwhile stays as it is. */
async function keepPage(
  tx: TenantWriteTx,
  p: StoredPayment,
  page: { sessionId: string; url: string },
): Promise<Step> {
  if (p.state === 'started' && p.session_id !== null && p.session_id !== page.sessionId) {
    // One key gives one page, so this cannot be. The payer goes to the page that is stored.
    return alarmed(tx, p, 'session_mismatch', destination(p) ?? sentence(p, 'closed'));
  }
  const known = destination(p);
  if (known !== null) throw new NothingToWrite(known);
  await tx.query(
    `update tenant.payments set session_id = $3, session_url = $4, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, p.id, page.sessionId, page.url],
  );
  return { to: redirect(page.url), wrote: 'opened' };
}

/** The provider will never make the page: an alarm. */
async function noPage(tx: TenantWriteTx, p: StoredPayment): Promise<Step> {
  const known = destination(p);
  if (known !== null) throw new NothingToWrite(known);
  return alarmed(tx, p, 'session_refused', sentence(p, 'closed'));
}

// ---- opening ----

/**
 * Failures that come back at every opening, because the key of a payment never changes: a stored
 * failure of the provider, and a key that was used with another request (the program that makes
 * the request was changed between two openings, and the first one was killed before it was stored).
 */
const LASTING = new Set(['replayed_failure', 'idempotency_error']);

/**
 * Opens a pay address of the tenant, whose id the caller takes from the host. A token that is
 * malformed, unknown or another tenant's gives the same `not_found`. With `unavailable` the provider
 * did not answer, nothing is stored, and the same address works later.
 */
export async function openPayment(
  tenantId: string,
  token: string,
  options: OpenPaymentOptions,
): Promise<OpenedPayment> {
  if (!isPayToken(token)) return { kind: 'not_found' };
  const payment = await paymentOfToken(tenantId, token);
  if (payment === null) return { kind: 'not_found' };

  if (payment.state === 'started' && payment.too_late) return sentence(payment, 'late');
  const known = destination(payment);
  if (known !== null) return known;
  // The billing stage of the tenant is not asked: a payment that was started may be finished.
  if ((await startingAccount(tenantId)) !== payment.account_id) return sentence(payment, 'closed');
  const provider = paymentProvider();
  // Without its key the feature is switched off in this deployment.
  if (provider === null) return sentence(payment, 'closed');

  let page: { sessionId: string; url: string };
  try {
    // The stored row and nothing else: the request must be the same, to the byte, every time.
    page = await provider.openCheckout({
      paymentId: payment.id,
      accountId: payment.account_id,
      currency: payment.currency,
      lines: payment.lines,
      email: payment.email,
      automaticTax: payment.automatic_tax,
      successUrl: payment.success_url,
      cancelUrl: payment.cancel_url,
      expiresAt: pageEnd(payment.pay_until),
    });
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    // The provider's code only: without it nobody could tell a wrong key of the platform, which
    // answers 503 to every payer, from an outage.
    console.error(`${PAY_ROUTE}: request ${options.requestId}: ${scrubError(error)}`);
    if (error.kind === 'unavailable' && !LASTING.has(error.code)) {
      return sentence(payment, 'unavailable');
    }
    return decided(tenantId, payment.id, options, noPage);
  }
  return decided(tenantId, payment.id, options, (tx, p) => keepPage(tx, p, page));
}
