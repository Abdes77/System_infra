// Starting a payment (autobuild/SPEC.md Q45.904): `preparePayment` writes the payment inside the
// caller's own change and calls nobody. The page at the provider is made when the payer opens the
// address on the client app (./open.ts). The address is derived (./pay-token.ts), so the same
// command gets the same one again.
//
// The app of the public sites uses this file and has no key of the provider: nothing it imports
// may import `./provider/` (test/tenant-payments/prepare.test.ts walks the imports).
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
import { payKey, payToken, payTokenHash } from './pay-token.ts';
import { paymentPurpose } from './purposes.ts';
import { paymentRow } from './rows.ts';
import { isActiveSiteAddress } from './seams.ts';
import type {
  ForgetPayer,
  PreparedPayment,
  PreparePayment,
  PreparePaymentInput,
  PreparePaymentRefusal,
} from './types.ts';

/** The path of the pay addresses on the client app; the token follows. */
export const PAY_PATH = '/api/pay';
/** The address makes a page this long. */
const PAY_MINUTES = 60;
/** The job that asks the provider about one payment (./look.ts); the worker knows it by this name. */
export const PAYMENTS_LOOK_JOB = 'payments.look';
/** By then a payment that was paid at once is worked off by its event. */
const FIRST_LOOK_MINUTES = 31;
const MAX_LINES = 100;
const MAX_URL_LENGTH = 2000;

// ---- the input ----

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** One of our ids. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);
/** An id of the purpose's own, never a text: it goes into audit rows (`payments_reference_id_check`). */
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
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

const isLocal = (url: URL): boolean => LOOPBACK.test(url.hostname) && localEnvironment();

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
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url))) return null;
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
  if (typeof referenceId !== 'string' || !REFERENCE.test(referenceId)) {
    fault('referenceId', 'invalid');
  }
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
      if (line?.kind !== 'item' && line?.kind !== 'delivery') fault(`lines.${i}.kind`, 'invalid');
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
    lines: lines.map(({ name, quantity, unitMinor, kind }) => ({
      name,
      quantity,
      unitMinor,
      kind,
    })),
    email,
    automaticTax,
    successUrl,
    cancelUrl,
    amountMinor,
  };
}

// ---- may a payment start ----

/**
 * The account the tenant takes payments with now; null when it takes none: the feature is off, or
 * there is no account that is ready.
 */
export async function startingAccount(tenantId: string): Promise<string | null> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime?.features.includes('payments.tenant')) return null;
  const account = await platformApi().payment_account_get(tenantId);
  return account?.state === 'ready' ? account.accountId : null;
}

/**
 * Both ways back have to lie on an active address of the tenant's own sites, or a caller's fault
 * could send a payer anywhere. An address with a port is none, this machine's in a local
 * environment aside. Asked in the caller's transaction: many orders at once would else hold every
 * connection of the pool and each wait for one more.
 */
async function checkOwnAddresses(tx: TenantWriteTx, i: CheckedInput): Promise<void> {
  const issues: ValidationIssue[] = [];
  for (const path of ['successUrl', 'cancelUrl'] as const) {
    const url = new URL(i[path]);
    const own =
      (url.port === '' || isLocal(url)) &&
      (await isActiveSiteAddress(tx.tenantId, url.hostname, tx));
    if (!own) issues.push({ path, code: 'not_own_address' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

// ---- writing ----

interface KnownPayment {
  id: string;
  payTokenHash: string;
}

/** The payment a command made; null for a new command. Takes no lock (4531, "Locks"). */
async function paymentOfCommand(tx: TenantWriteTx, i: CheckedInput): Promise<KnownPayment | null> {
  const [row] = await tx.query<Row & { pay_token_hash: string }>(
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
  if (!same) throw new ValidationError([{ path: 'commandId', code: 'key_reused' }]);
  return { id: payment.id, payTokenHash: row.pay_token_hash };
}

/** Writes the payment; false when the same command has made one meanwhile. */
async function insertPayment(
  tx: TenantWriteTx,
  i: CheckedInput,
  p: { id: string; accountId: string; payTokenHash: string },
): Promise<boolean> {
  const [row] = await tx.query<{ look_at: Date }>(
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines, email,
        automatic_tax, success_url, cancel_url, account_id, pay_token_hash, created_at, pay_until,
        look_at, state)
     values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::bigint, $7, $8::jsonb, $9, $10::boolean,
             $11, $12, $13, $14, now(), now() + make_interval(mins => $15::int),
             date_trunc('milliseconds', now()) + make_interval(mins => $16::int), 'started')
     on conflict (tenant_id, command_id) do nothing
     returning look_at`,
    [
      tx.tenantId,
      p.id,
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
      p.accountId,
      p.payTokenHash,
      PAY_MINUTES,
      FIRST_LOOK_MINUTES,
    ],
  );
  if (row === undefined) return false;
  await writeEvent(tx, {
    topic: 'payments.started',
    payload: { paymentId: p.id, purpose: i.purpose, referenceId: i.referenceId },
  });
  // The first look, stored with the payment: from here on one job is always to come.
  await enqueueJob(tx, PAYMENTS_LOOK_JOB, { paymentId: p.id }, { runAt: row.look_at });
  return true;
}

const refused = (code: PreparePaymentRefusal): PreparedPayment => ({ ok: false, code });

const addressOf = async (
  tx: TenantWriteTx,
  paymentId: string,
  token: string,
): Promise<PreparedPayment> => ({
  ok: true,
  paymentId,
  payUrl: `${await tenantOrigin(tx.tenantId)}${PAY_PATH}/${token}`,
});

/** The address of a payment that is there: the one it always had, or none. */
function sameAddress(
  tx: TenantWriteTx,
  key: Buffer | null,
  known: KnownPayment,
): PreparedPayment | Promise<PreparedPayment> {
  if (key === null) return refused('pay_key_missing');
  const token = payToken(key, tx.tenantId, known.id);
  // The key was changed since: this address would be a 404.
  if (payTokenHash(token) !== known.payTokenHash) return refused('pay_key_missing');
  return addressOf(tx, known.id, token);
}

/**
 * Starts a payment inside the caller's change: what the change does and the payment are stored
 * together or not at all. The same `commandId` again answers the same payment with the same
 * address, before anything about the tenant is asked, so a buyer whose first answer was lost goes
 * on. A refusal (`ok: false`) has written nothing. Fails with a `ValidationError`: a path of the
 * input; `commandId` `key_reused`; `successUrl` or `cancelUrl` `not_own_address`.
 */
export const preparePayment: PreparePayment = async (tx, input) => {
  const checked = checkedInput(input);
  const { tenantId } = tx;
  const key = payKey();
  const known = await paymentOfCommand(tx, checked);
  if (known !== null) return sameAddress(tx, key, known);

  if (key === null) return refused('pay_key_missing');
  const { stage } = await platformApi().billing_stage(tenantId);
  if (stage === 'restricted' || stage === 'shut') return refused('tenant_restricted');
  const accountId = await startingAccount(tenantId);
  if (accountId === null) return refused('account_not_ready');
  await checkOwnAddresses(tx, checked);

  const id = newId();
  const token = payToken(key, tenantId, id);
  if (await insertPayment(tx, checked, { id, accountId, payTokenHash: payTokenHash(token) })) {
    return addressOf(tx, id, token);
  }
  // The same command on another connection was faster; the insert waited for its commit.
  const first = await paymentOfCommand(tx, checked);
  if (first === null) throw new Error('payments: the payment of the command is not there');
  return sameAddress(tx, key, first);
};

/**
 * Empties the e-mail address of the payments of one reference, inside the caller's change: what
 * `eraseSitePerson` calls for each order of the person. An address also goes as soon as its
 * payment leaves `started` (./apply.ts, ./look.ts).
 */
export const forgetPayer: ForgetPayer = async (tx, { purpose, referenceId }) => {
  await tx.query(
    `update tenant.payments set email = null, updated_at = now()
      where tenant_id = $1::uuid and purpose = $2 and reference_id = $3 and email is not null`,
    [tx.tenantId, purpose, referenceId],
  );
};
