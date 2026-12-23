// Starting a payment (autobuild/SPEC.md Q45.904): `preparePayment` writes the payment and a token
// of its pay address inside the caller's own change and calls nobody. The page at the provider is
// made when the payer opens the address on the client app (./open.ts).
//
// The app of the public sites uses this file and has no key of the provider: nothing it imports
// may import `./provider/` (test/tenant-payments/prepare.test.ts walks the imports).
import { createHash, randomBytes } from 'node:crypto';
import {
  platformApi,
  type Row,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { tenantOrigin } from '../domain.ts';
import { MAXIMUM_MINOR, MINIMUM_MINOR, sumOfLines } from './amounts.ts';
import { localEnvironment } from './config.ts';
import { paymentPurpose } from './purposes.ts';
import { paymentRow } from './rows.ts';
import type { PaymentRow, PreparePayment, PreparePaymentInput } from './types.ts';

/** The path of the pay addresses on the client app; the token follows. */
export const PAY_PATH = '/api/pay';
/** An address opens this long; the provider keeps the idempotency key for 24 hours. */
const OPENS_HOURS = 22;
/** The page itself ends later, so that one made in the last minute still has the hour it needs. */
const EXPIRES_HOURS = 23;
/** The job that asks the provider about one payment (./look.ts); the worker knows it by this name. */
export const PAYMENTS_LOOK_JOB = 'payments.look';
/** By then a payment that was paid at once is worked off by its event. */
const FIRST_LOOK_MINUTES = 31;
const MAX_TOKENS = 10;
const MAX_LINES = 100;
const MAX_URL_LENGTH = 2000;

/** What the database keeps of a pay token. */
export const payTokenHash = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

const refused = (path: string, code: string) => new ValidationError([{ path, code }]);

// ---- the input ----

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** One of our ids. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);
const LOOPBACK = /^(127(\.\d{1,3}){3}|\[::1\]|(.+\.)?localhost)$/;

/** A text the database can hold and the provider takes: not blank, no NUL, no half character. */
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.trim() !== '' &&
  value.length <= max &&
  !value.includes('\0') &&
  !/\p{Surrogate}/u.test(value);

const isWhole = (value: unknown, least: number, most: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

/**
 * An address the payer comes back to, in its normal form (printable ASCII, so that it fits a
 * header); null when it is none. A brace would let the provider put something in its place.
 */
function returnAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  if (url === null || url.username !== '' || url.password !== '') return null;
  // The stored form too: a wide brace in a host name becomes a plain one there.
  if (/[{}]/.test(value + url.href)) return null;
  const local = url.protocol === 'http:' && LOOPBACK.test(url.hostname) && localEnvironment();
  if (url.protocol !== 'https:' && !local) return null;
  return value.length <= MAX_URL_LENGTH && url.href.length <= MAX_URL_LENGTH ? url.href : null;
}

type CheckedInput = PreparePaymentInput & { amountMinor: number };

/** The input as it is stored, with its amount; every fault of it in one `ValidationError`. */
function checkedInput(input: PreparePaymentInput): CheckedInput {
  const issues: ValidationIssue[] = [];
  const fault = (path: string, code: string) => issues.push({ path, code });
  const { purpose, referenceId, commandId, currency, automaticTax } = input;

  if (typeof purpose !== 'string' || paymentPurpose(purpose) === undefined) {
    fault('purpose', 'unknown_purpose');
  }
  if (!isText(referenceId, 200)) fault('referenceId', 'invalid');
  if (!isId(commandId)) fault('commandId', 'invalid_id');
  if (typeof automaticTax !== 'boolean') fault('automaticTax', 'invalid');
  const email = input.email === '' ? null : input.email;
  if (email !== null && !isText(email, 320)) fault('email', 'invalid');
  const successUrl = returnAddress(input.successUrl);
  if (successUrl === null) fault('successUrl', 'invalid_address');
  const cancelUrl = returnAddress(input.cancelUrl);
  if (cancelUrl === null) fault('cancelUrl', 'invalid_address');
  const least = MINIMUM_MINOR.get(currency);
  if (least === undefined) fault('currency', 'currency_not_supported');

  const lines = Array.isArray(input.lines) ? input.lines : [];
  let amountMinor = 0;
  if (lines.length === 0) fault('lines', 'required');
  else if (lines.length > MAX_LINES) fault('lines', 'too_many');
  else {
    const before = issues.length;
    lines.forEach((line, i) => {
      if (!isText(line?.name, 250)) fault(`lines.${i}.name`, 'invalid');
      if (!isWhole(line?.quantity, 1, 9999)) fault(`lines.${i}.quantity`, 'out_of_range');
      if (!isWhole(line?.unitMinor, 0, Number.MAX_SAFE_INTEGER)) {
        fault(`lines.${i}.unitMinor`, 'out_of_range');
      }
    });
    if (issues.length === before) {
      const sum = sumOfLines(lines);
      if (sum === null || sum > MAXIMUM_MINOR) fault('lines', 'amount_too_large');
      else if (least !== undefined && sum < least) fault('lines', 'amount_too_small');
      else amountMinor = sum;
    }
  }
  if (issues.length > 0 || successUrl === null || cancelUrl === null) {
    throw new ValidationError(issues);
  }
  return {
    purpose,
    referenceId,
    commandId,
    currency,
    lines: lines.map(({ name, quantity, unitMinor }) => ({ name, quantity, unitMinor })),
    email,
    automaticTax,
    successUrl,
    cancelUrl,
    amountMinor,
  };
}

// ---- may a payment start ----

/**
 * The account the tenant takes payments with now, or why it takes none: the feature is off, or
 * there is no account that is ready.
 */
export async function startingAccount(
  tenantId: string,
): Promise<{ accountId: string } | { off: 'payments_off' | 'payments_not_ready' }> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime?.features.includes('payments.tenant')) return { off: 'payments_off' };
  const account = await platformApi().payment_account_get(tenantId);
  if (account?.state !== 'ready') return { off: 'payments_not_ready' };
  return { accountId: account.accountId };
}

// ---- writing ----

/** The payment a command made; null for a new command. Takes no lock (4531, "Locks"). */
async function paymentOfCommand(tx: TenantWriteTx, i: CheckedInput): Promise<PaymentRow | null> {
  const [row] = await tx.query<Row>(
    `select * from tenant.payments where tenant_id = $1::uuid and command_id = $2::uuid`,
    [tx.tenantId, i.commandId],
  );
  if (row === undefined) return null;
  const payment = paymentRow(row);
  const same =
    payment.purpose === i.purpose &&
    payment.referenceId === i.referenceId &&
    payment.amountMinor === i.amountMinor &&
    payment.currency === i.currency;
  if (!same) throw refused('commandId', 'key_reused');
  return payment;
}

/** Writes the payment; null when the same command has made one meanwhile. */
async function insertPayment(
  tx: TenantWriteTx,
  i: CheckedInput,
  accountId: string,
): Promise<string | null> {
  const id = newId();
  const [row] = await tx.query<{ look_at: Date }>(
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines, email,
        automatic_tax, success_url, cancel_url, account_id, opens_until, expires_at, look_at,
        state)
     values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::bigint, $7, $8::jsonb, $9, $10::boolean,
             $11, $12, $13, now() + make_interval(hours => $14::int),
             now() + make_interval(hours => $15::int),
             date_trunc('milliseconds', now()) + make_interval(mins => $16::int), 'started')
     on conflict (tenant_id, command_id) do nothing
     returning look_at`,
    [
      tx.tenantId,
      id,
      i.purpose,
      i.referenceId,
      i.commandId,
      i.amountMinor,
      i.currency,
      JSON.stringify(i.lines),
      i.email,
      i.automaticTax,
      i.successUrl,
      i.cancelUrl,
      accountId,
      OPENS_HOURS,
      EXPIRES_HOURS,
      FIRST_LOOK_MINUTES,
    ],
  );
  if (row === undefined) return null;
  await writeEvent(tx, {
    topic: 'payments.started',
    payload: { paymentId: id, purpose: i.purpose, referenceId: i.referenceId },
  });
  // The first look, stored with the payment: from here on one job is always to come.
  await enqueueJob(tx, PAYMENTS_LOOK_JOB, { paymentId: id }, { runAt: row.look_at });
  return id;
}

/** A new token of the payment, its hash stored. */
async function insertToken(tx: TenantWriteTx, paymentId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await tx.query(
    `insert into tenant.payment_tokens (tenant_id, token_hash, payment_id, created_at)
     values ($1::uuid, $2, $3::uuid, clock_timestamp())`,
    [tx.tenantId, payTokenHash(token), paymentId],
  );
  return token;
}

/**
 * Makes room for one more token: the oldest go. Never waits: of two transactions at once one
 * removes and the other leaves it to the next call, because a wait here, while holding rows of the
 * caller, could end in a deadlock. So there can be one token too many for a while.
 */
const dropOldTokens = (tx: TenantWriteTx, paymentId: string) =>
  tx.query(
    `with turn as materialized (
       select pg_try_advisory_xact_lock(
         hashtextextended('erp.payment_tokens:' || $2::uuid::text, 0)) as mine)
     delete from tenant.payment_tokens
      where tenant_id = $1::uuid and (select mine from turn) and token_hash in (
        select token_hash from tenant.payment_tokens
         where tenant_id = $1::uuid and payment_id = $2::uuid
         order by created_at desc, token_hash
        offset $3::int)`,
    [tx.tenantId, paymentId, MAX_TOKENS - 1],
  );

/**
 * Starts a payment inside the caller's change: what the change does and the payment are stored
 * together or not at all. The same `commandId` again answers the same payment with one more
 * address that works, also when the feature was switched off meanwhile. Fails with a
 * `ValidationError`: a path of the input; `commandId` `key_reused`; `payment` `payments_off` or
 * `payments_not_ready`.
 */
export const preparePayment: PreparePayment = async (tx, input) => {
  const checked = checkedInput(input);
  const answer = async (paymentId: string) => {
    const token = await insertToken(tx, paymentId);
    const payUrl = `${await tenantOrigin(tx.tenantId)}${PAY_PATH}/${token}`;
    return { paymentId, payUrl };
  };

  let known = await paymentOfCommand(tx, checked);
  if (known === null) {
    const account = await startingAccount(tx.tenantId);
    if ('off' in account) throw refused('payment', account.off);
    const id = await insertPayment(tx, checked, account.accountId);
    if (id !== null) return answer(id);
    // The same command on another connection was faster; the insert waited for its commit.
    known = await paymentOfCommand(tx, checked);
    if (known === null) throw new Error('payments: the payment of the command is not there');
  }
  await dropOldTokens(tx, known.id);
  return answer(known.id);
};
