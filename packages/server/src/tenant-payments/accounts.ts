// The tenant's own Stripe account (autobuild/SPEC.md Q45.902): connecting it, looking at what it
// may do, disconnecting it. Stripe's pages collect everything; we keep the account's id and state
// in the platform database (`payment_account_*` of `platformApi()`). The tenant always comes from
// the caller's context, never from an input, and so does the account: no caller names one.
//
// An account id is in no error, log line, audit row, event or answer of this file; neither is the
// address of a page, except as the answer of `connectAccount`.
import { createHash } from 'node:crypto';
import {
  type Actor,
  commitChange,
  PlatformApiError,
  platformApi,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { tenantOrigin } from '../domain.ts';
import { assertTenantWritable } from '../hosting/writable.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { PaymentProviderError } from './errors.ts';
import { type PaymentProvider, paymentProvider } from './provider/index.ts';
import type { AccountState, ProviderAccount } from './types.ts';

const HOUR_MS = 3_600_000;

/** The account is not in the state the call needs: the API's `CONFLICT`. */
export class PaymentAccountConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(readonly reason: 'payments_connected' | 'payments_account_changed') {
    super(reason);
    this.name = 'PaymentAccountConflictError';
  }
}

/** A refusal the API answers as `VALIDATION`, path `account`. */
const refused = (code: string, message?: string) =>
  new ValidationError([{ path: 'account', code, ...(message === undefined ? {} : { message }) }]);

/** Runs a call to the provider; its failure becomes a refusal with the provider's code only. */
async function asked<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    if (error.kind === 'not_configured') throw refused('payments_not_configured');
    throw refused(`payments_provider_${error.kind}`, error.code);
  }
}

/** Tells the platform's operators, without an id: whoever is on call looks at the platform's key. */
async function alarm(code: string, report: ErrorReporter): Promise<void> {
  const error = new Error(`tenant payments: ${code}`);
  console.error(scrubError(error));
  try {
    await report(error, { requestId: 'tenant-payments' });
  } catch (failure) {
    console.error('tenant payments: the alarm could not be sent', scrubError(failure));
  }
}

export interface AccountOptions {
  /** The caller's provider object, whose time budget counts; default: a request's own. */
  provider?: PaymentProvider;
  /** Where alarms go; default `reportError`. */
  report?: ErrorReporter;
}

// ---- the stored state ----

/** What `payments.account.get` answers. */
export interface AccountStatus {
  configured: boolean;
  testMode: boolean;
  state: 'none' | AccountState;
  updatedAt: string | null;
}

/** The tenant's account as it is stored; the provider is not asked. */
export async function accountStatus(tenantId: string): Promise<AccountStatus> {
  const provider = paymentProvider();
  const row = await platformApi().payment_account_get(tenantId);
  return {
    configured: provider !== null,
    testMode: provider !== null && !provider.livemode,
    state: row?.state ?? 'none',
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

// ---- looking ----

/** The state for what the provider says; `stored` is the state the row has now. */
function stateOf(a: ProviderAccount, stored: AccountState, deauthorized: boolean): AccountState {
  if (a.closed || (a.revoked && deauthorized)) return 'closed';
  // Without the signed event this is never `closed`: with a wrong or changed key of the platform
  // Stripe answers the same for every tenant, and all of them would lose their accounts at once.
  if (a.revoked) return 'limited';
  // Money that is taken but never paid out helps no tenant: both, or it is not ready.
  if (a.stripeCarriesLosses && a.cardPayments && a.payouts) return 'ready';
  return stored === 'ready' || stored === 'limited' ? 'limited' : 'open';
}

export interface RefreshAccountOptions extends AccountOptions {
  /** True only for the signed event that says the tenant took the platform's access away. */
  deauthorized?: boolean;
}

/**
 * Asks the provider what the tenant's account may do and stores it. Answers the state that is
 * stored afterwards (that of a newer look, when this one came late) and whether the platform may
 * no longer act on the account; null when `accountId` is not the tenant's current account, or
 * was disconnected: then nobody is asked and nothing changes. Fails with a `PaymentProviderError`
 * when the provider does not say, and the stored state stays.
 */
export async function refreshAccount(
  tenantId: string,
  accountId: string,
  options: RefreshAccountOptions = {},
): Promise<{ state: AccountState; revoked: boolean } | null> {
  const api = platformApi();
  // Before the provider is asked: `askedAt` is the time of this look by the database's clock.
  const row = await api.payment_account_get(tenantId);
  if (row === null || row.accountId !== accountId || row.state === 'closed') return null;
  const provider = options.provider ?? paymentProvider();
  if (provider === null) {
    throw new PaymentProviderError('not_configured', 'not_configured', 'readAccount');
  }
  const account = await provider.readAccount(accountId);
  const deauthorized = options.deauthorized === true;
  const state = stateOf(account, row.state, deauthorized);
  const stored = await api.payment_account_set(tenantId, accountId, state, row.askedAt);
  if (account.revoked && !deauthorized) {
    await alarm('account_revoked', options.report ?? reportError);
  }
  if (stored) return { state, revoked: account.revoked };
  const now = await api.payment_account_get(tenantId);
  return now?.accountId === accountId ? { state: now.state, revoked: account.revoked } : null;
}

// ---- connecting ----

export interface ConnectAccountInput {
  /** The address of the administrator who connects. */
  email: string;
  /** The name of the tenant. */
  name: string;
  /** Two capital letters. */
  country: string;
}

export interface ConnectAccountOptions extends AccountOptions {
  /** The clock of the idempotency key. */
  now?: () => Date;
}

/**
 * The idempotency key of a new account. The same within the hour for the same person and input,
 * so a double click or a crash before our commit gives the same account; another for another
 * administrator, a corrected country, after a disconnect, and in the next hour, because Stripe
 * would answer the old key with its old result or refuse it.
 */
function accountKey(tenantId: string, accounts: number, now: Date, i: ConnectAccountInput): string {
  const hour = Math.floor(now.getTime() / HOUR_MS);
  const input = createHash('sha256')
    .update(JSON.stringify([i.email, i.name, i.country]))
    .digest('hex')
    .slice(0, 16);
  return `acct_${tenantId}_${accounts}_${hour}_${input}`;
}

/**
 * What `connect` goes on with when the account Stripe made is stored already as a closed one of
 * this tenant: a call at the same time got the same account from Stripe (one idempotency key) and
 * stored it first. Null when it is another tenant's.
 */
async function ownClosed(
  tenantId: string,
  accountId: string,
): Promise<{ accountId: string; state: AccountState } | null> {
  const owner = await platformApi().payment_account_find(accountId);
  if (owner?.tenantId !== tenantId) return null;
  const current = await platformApi().payment_account_get(tenantId);
  if (current === null || current.state === 'closed') {
    throw new PaymentAccountConflictError('payments_account_changed');
  }
  return current;
}

/** Binds the new account to the tenant and answers the tenant's account as it is afterwards. */
async function bindAccount(
  db: TenantDb,
  actor: Actor,
  accountId: string,
  report: ErrorReporter,
): Promise<{ accountId: string; state: AccountState }> {
  try {
    return await commitChange(db, {
      actor,
      action: 'payments.account_connect',
      object: { kind: 'payment_account', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: () => platformApi().payment_account_put(db.tenantId, 'stripe', accountId),
      audit: (row) => ({ state: row.state }),
      events: (row) => [{ topic: 'payments.account_connected', payload: { state: row.state } }],
    });
  } catch (error) {
    if (!(error instanceof PlatformApiError && error.code === 'ACCOUNT_TAKEN')) throw error;
    const own = await ownClosed(db.tenantId, accountId);
    if (own !== null) return own;
    await alarm('account_taken', report);
    throw refused('payments_provider_refused');
  }
}

/**
 * The address of Stripe's page for the tenant's account, which is made when the tenant has none
 * (the caller has checked who may: ./access.ts). An account the tenant has is looked at first,
 * because the event that says "ready" may be late or never come. Refusals: `ValidationError` with
 * the codes of `payments.account.connect`, and `PaymentAccountConflictError`.
 */
export async function connectAccount(
  db: TenantDb,
  actor: Actor,
  input: ConnectAccountInput,
  options: ConnectAccountOptions = {},
): Promise<{ state: AccountState; url: string }> {
  const { tenantId } = db;
  const provider = options.provider ?? paymentProvider();
  if (provider === null) throw refused('payments_not_configured');
  const report = options.report ?? reportError;

  const page = async (accountId: string): Promise<string> => {
    const origin = await tenantOrigin(tenantId);
    const { url } = await asked(
      provider.accountPage({
        accountId,
        returnUrl: `${origin}/?payments=returned`,
        refreshUrl: `${origin}/?payments=again`,
      }),
    );
    return url;
  };

  const current = await platformApi().payment_account_get(tenantId);
  if (current !== null && current.state !== 'closed') {
    const seen = await asked(refreshAccount(tenantId, current.accountId, { provider, report }));
    if (seen === null) throw new PaymentAccountConflictError('payments_account_changed');
    if (seen.revoked) throw refused('payments_account_revoked');
    if (seen.state === 'ready') throw new PaymentAccountConflictError('payments_connected');
    // An account closed at Stripe opens no page any more: the tenant gets a new one below.
    if (seen.state !== 'closed') return { state: seen.state, url: await page(current.accountId) };
  }

  // The account is noted in the tenant's log when it is bound: a workspace that is moving is refused
  // before Stripe makes one that nobody here would know.
  await assertTenantWritable(db, actor);
  const key = accountKey(tenantId, current?.accounts ?? 0, options.now?.() ?? new Date(), input);
  const made = await asked(provider.createAccount({ tenantId, ...input, key }));
  if (!made.stripeCarriesLosses) throw refused('payments_liability');
  // Of two calls at once one account is bound, and both go on with that one.
  const bound = await bindAccount(db, actor, made.accountId, report);
  return { state: bound.state, url: await page(bound.accountId) };
}

// ---- disconnecting ----

/**
 * Ends the use of the tenant's account. The provider is not told: the account is the tenant's own,
 * and it takes the platform's access away in its own dashboard. Without an account, or with a
 * closed one, nothing changes.
 */
export async function disconnectAccount(db: TenantDb, actor: Actor): Promise<void> {
  const { tenantId } = db;
  const row = await platformApi().payment_account_get(tenantId);
  if (row === null || row.state === 'closed') return;
  await commitChange(db, {
    actor,
    action: 'payments.account_disconnect',
    object: { kind: 'payment_account', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {
      const { accountId, askedAt } = row;
      // Another account took this one's place meanwhile, and that one is still connected.
      const now = await platformApi().payment_account_get(tenantId);
      if (now !== null && now.state !== 'closed' && now.accountId !== accountId) {
        throw new PaymentAccountConflictError('payments_account_changed');
      }
      const stored = await platformApi().payment_account_set(
        tenantId,
        accountId,
        'closed',
        askedAt,
      );
      if (!stored) throw new PaymentAccountConflictError('payments_account_changed');
    },
    audit: () => ({ state: 'closed' }),
    events: () => [{ topic: 'payments.account_disconnected', payload: { state: 'closed' } }],
  });
}
