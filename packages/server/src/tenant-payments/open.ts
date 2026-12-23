// Opening a pay address (autobuild/SPEC.md Q45.904): the payment of the token, and for one that
// has no page yet the page at the provider, made exactly once.
//
// The request to the provider is made of the stored row alone and carries the payment id as its
// idempotency key, so whoever repeats it (a double click, the next visit after a killed process)
// gets the same page. The browser is sent there only after the page is stored. The provider keeps
// a key for 24 hours; an address that has no page yet opens for 22.
import { type Actor, commitChange, getTenantDb, type Row, type TenantWriteTx } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import { PaymentProviderError } from './errors.ts';
import { payTokenHash, startingAccount } from './prepare.ts';
import { type CheckoutInput, paymentProvider } from './provider/index.ts';
import { lockPayment, type PaymentAlarmCode, paymentAlarm, reportPaymentAlarm } from './rows.ts';

/** 32 bytes in base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** What an opened address answers; `not_found` says nothing of why. */
export type OpenedPayment =
  | { kind: 'not_found' }
  | { kind: 'redirect'; location: string }
  | { kind: 'unavailable' };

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
  expires_at: Date;
  session_id: string | null;
  session_url: string | null;
  state: string;
}

/** Where a payment sends the browser by what is stored; null: it is started and has no page. */
function destination(p: StoredPayment): string | null {
  if (p.state === 'started') return p.session_url;
  return p.state === 'expired' ? p.cancel_url : p.success_url;
}

/** The payment of a token of this tenant, and whether its address no longer makes a page. */
async function paymentOfToken(
  tenantId: string,
  token: string,
): Promise<(StoredPayment & { too_late: boolean }) | null> {
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<StoredPayment & { too_late: boolean }>(
      `select p.*, p.opens_until <= now() as too_late
         from tenant.payment_tokens t
         join tenant.payments p on p.tenant_id = t.tenant_id and p.id = t.payment_id
        where t.tenant_id = $1::uuid and t.token_hash = $2`,
      [tx.tenantId, payTokenHash(token)],
    ),
  );
  return row ?? null;
}

// ---- storing what the provider answered ----

interface Step {
  location: string;
  /** What was written. */
  wrote: 'opened' | PaymentAlarmCode;
}

/** Thrown by a change that has nothing to write, so that it leaves no audit row and no event. */
class NothingToWrite extends Error {
  constructor(readonly location: string) {
    super('nothing to write');
  }
}

/**
 * Decides on the payment under its lock and stores that in one change; answers where the browser
 * goes.
 */
async function decided(
  tenantId: string,
  paymentId: string,
  options: OpenPaymentOptions,
  decide: (tx: TenantWriteTx, p: StoredPayment) => Promise<Step>,
): Promise<string> {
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
    if (error instanceof NothingToWrite) return error.location;
    throw error;
  }
  if (step.wrote !== 'opened') {
    await reportPaymentAlarm({ tenantId, paymentId, code: step.wrote, requestId }, options.report);
  }
  return step.location;
}

/** Raises an alarm of the payment, once, and sends the browser to `location`. */
async function alarmed(
  tx: TenantWriteTx,
  p: StoredPayment,
  code: PaymentAlarmCode,
  location: string,
): Promise<Step> {
  if (!(await paymentAlarm(tx, p.id, code))) throw new NothingToWrite(location);
  return { location, wrote: code };
}

/** Stores the page of a payment, once; one that was paid or expired meanwhile stays as it is. */
async function keepPage(
  tx: TenantWriteTx,
  p: StoredPayment,
  page: { sessionId: string; url: string },
): Promise<Step> {
  if (p.state === 'started' && p.session_id !== null && p.session_id !== page.sessionId) {
    // One key gives one page, so this cannot be. The payer goes to the page that is stored.
    return alarmed(tx, p, 'session_mismatch', p.session_url ?? p.cancel_url);
  }
  const known = destination(p);
  if (known !== null) throw new NothingToWrite(known);
  await tx.query(
    `update tenant.payments set session_id = $3, session_url = $4, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, p.id, page.sessionId, page.url],
  );
  return { location: page.url, wrote: 'opened' };
}

/** The provider will never make the page: an alarm, and the payer goes back. */
async function noPage(tx: TenantWriteTx, p: StoredPayment): Promise<Step> {
  const known = destination(p);
  if (known !== null) throw new NothingToWrite(known);
  return alarmed(tx, p, 'session_refused', p.cancel_url);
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
 * malformed, unknown or another tenant's gives the same `not_found`. `unavailable`: the provider
 * did not answer, nothing is stored, and the same address works later.
 */
export async function openPayment(
  tenantId: string,
  token: string,
  options: OpenPaymentOptions,
): Promise<OpenedPayment> {
  if (!TOKEN.test(token)) return { kind: 'not_found' };
  const payment = await paymentOfToken(tenantId, token);
  if (payment === null) return { kind: 'not_found' };
  const redirect = (location: string): OpenedPayment => ({ kind: 'redirect', location });

  const known = destination(payment);
  if (known !== null) return redirect(known);
  if (payment.too_late) return redirect(payment.cancel_url);
  const account = await startingAccount(tenantId);
  if ('off' in account || account.accountId !== payment.account_id) {
    return redirect(payment.cancel_url);
  }
  const provider = paymentProvider();
  // Without its key the feature is switched off in this deployment.
  if (provider === null) return redirect(payment.cancel_url);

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
      expiresAt: payment.expires_at,
    });
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    // The provider's code only: without it nobody could tell a wrong key of the platform, which
    // answers 503 to every payer, from an outage.
    console.error(`payments pay: request ${options.requestId}: ${scrubError(error)}`);
    if (error.kind === 'unavailable' && !LASTING.has(error.code)) return { kind: 'unavailable' };
    return redirect(await decided(tenantId, payment.id, options, noPage));
  }
  return redirect(await decided(tenantId, payment.id, options, (tx, p) => keepPage(tx, p, page)));
}
