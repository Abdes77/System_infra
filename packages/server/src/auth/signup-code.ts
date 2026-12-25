// The six-digit code of a card-less trial at signup (docs/design/part-06.md 2.15 and 4.3, step
// T06BS07b): the visitor proves the address before a workspace is made without payment.
//
// The code lives in the sign-in library's `auth.verification` table and is reached only through
// the keyed functions of ./keys.ts (`auth_verification_by_identifier`, `_insert`, `_update`,
// `_delete`): no new table, column or function. One row per signup:
//   identifier `signup-code:<signupId>`
//   value      `<lower-case hex SHA-256 of the code>:<wrong attempts>`
//   expires_at now + CODE_SECONDS (the sign-in code's lifetime)
// The code itself is never stored. Five wrong codes end the signup: from then on no code is
// accepted for it, the right one included, and none is sent again (the person starts a new
// signup). The right code deletes the row. Every read and write of one signup's row runs in one
// transaction under an advisory lock of that row, so parallel guesses are counted one by one.
//
// A trial `signup_mark_trial` refused leaves a second row, `signup-refused:<signupId>` for a day,
// which `signup.status` reads to send the browser to Checkout (no platform function reads the
// funnel events; docs/DECISIONS.md, T06BS07b).
//
// Sending counts against the per-address limit of the sign-in codes (`CODES_PER_ADDRESS`, 5 an
// hour, shared with them) and uses the sign-in code mail as platform mail.
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { sendEmail } from '../adapters/email.ts';
import { signInCodeMessage } from '../emails/index.ts';
import { clientIp } from '../middleware/client-ip.ts';
import { addressKey } from '../middleware/route-limiter.ts';
import { authSecret, CODE_SECONDS } from './instance.ts';
import { recordAuthCall } from './keys.ts';
import { countCodeRequest } from './rate-limit.ts';

/** The wrong codes after which a signup accepts no code. */
export const SIGNUP_CODE_ATTEMPTS = 5;
/** How long a refused trial keeps its way to Checkout through `signup.status`, in seconds. */
export const TRIAL_REFUSED_SECONDS = 24 * 60 * 60;

const CODE_PREFIX = 'signup-code:';
const REFUSED_PREFIX = 'signup-refused:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A row of `auth.verification` as the keyed functions return it. */
interface VerificationRow {
  id: string;
  identifier: string;
  value: string;
  expires_at: string;
}

/** `sent`; `limited`: the address had its codes for this hour; `ended`: the signup accepts none. */
export type SignupCodeSend = 'sent' | 'limited' | 'ended';
/** `ok`: the right code (the row is gone); `wrong`: counted; `ended`: five wrong before, or none. */
export type SignupCodeCheck = 'ok' | 'wrong' | 'ended';

export interface SignupCodeDeps {
  db?: AuthDb;
  /** Sends the code; default: the sign-in code mail through `sendEmail` as platform mail. */
  sendCode?(email: string, code: string): Promise<void>;
  /** The time; default `Date.now()`. */
  now?(): number;
}

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** `<hash>:<attempts>` of a row; null for a value that is not one. */
function parse(value: string): { hash: string; attempts: number } | null {
  const at = value.lastIndexOf(':');
  if (at < 0) return null;
  const hash = value.slice(0, at);
  const attempts = Number(value.slice(at + 1));
  if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isInteger(attempts) || attempts < 0) return null;
  return { hash, attempts };
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

async function rowsOf(sql: SqlRunner, identifier: string): Promise<VerificationRow[]> {
  recordAuthCall('verification', 'signupCode', 'identifier');
  const rows = await sql.query<{ r: unknown }>(
    'select r from platform_api.auth_verification_by_identifier($1::text, $2::int, $3::int) as r',
    [identifier, 200, 0],
  );
  return rows.map((x) => (typeof x.r === 'string' ? JSON.parse(x.r) : x.r) as VerificationRow);
}

async function insertRow(
  sql: SqlRunner,
  identifier: string,
  value: string,
  expiresAt: Date,
): Promise<void> {
  recordAuthCall('verification', 'signupCode', 'id');
  const row = { id: newId(), identifier, value, expires_at: expiresAt.toISOString() };
  await sql.query('select platform_api.auth_verification_insert($1::jsonb)', [row]);
}

async function updateRow(sql: SqlRunner, id: string, patch: Record<string, unknown>) {
  recordAuthCall('verification', 'signupCode', 'id');
  await sql.query('select platform_api.auth_verification_update($1::uuid, $2::jsonb)', [
    id,
    { ...patch, updated_at: new Date().toISOString() },
  ]);
}

async function deleteRows(sql: SqlRunner, rows: VerificationRow[]): Promise<void> {
  if (rows.length === 0) return;
  recordAuthCall('verification', 'signupCode', 'id');
  await sql.query('select platform_api.auth_verification_delete($1::uuid[])', [
    rows.map((r) => r.id),
  ]);
}

/** Runs `fn` in one transaction holding the advisory lock of the identifier. */
function locked<T>(db: AuthDb, identifier: string, fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `auth.verification:${identifier}`,
    ]);
    return fn(tx);
  });
}

const defaultSend = async (email: string, code: string): Promise<void> => {
  await sendEmail({
    ...(await signInCodeMessage(email, { code, minutes: CODE_SECONDS / 60 })),
    platform: true,
  });
};

/**
 * Makes and mails the code of a signup. A signup that already has a code keeps its wrong
 * attempts (a new code does not reset them), and one that had five wrong codes gets none.
 */
export async function sendSignupCode(
  signupId: string,
  email: string,
  deps: SignupCodeDeps = {},
): Promise<SignupCodeSend> {
  if (!UUID.test(signupId)) throw new Error('signup code: invalid signup id');
  const db = deps.db ?? authDb();
  const now = deps.now?.() ?? Date.now();
  const identifier = `${CODE_PREFIX}${signupId}`;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const outcome = await locked(db, identifier, async (tx): Promise<SignupCodeSend> => {
    const rows = await rowsOf(tx, identifier);
    const current = rows[0];
    const attempts = current ? (parse(current.value)?.attempts ?? SIGNUP_CODE_ATTEMPTS) : 0;
    if (attempts >= SIGNUP_CODE_ATTEMPTS) return 'ended';
    if (!(await countCodeRequest(tx, 'auth', email)).allowed) return 'limited';
    const value = `${sha256(code)}:${attempts}`;
    const expiresAt = new Date(now + CODE_SECONDS * 1000);
    if (current) {
      await updateRow(tx, current.id, { value, expires_at: expiresAt.toISOString() });
      await deleteRows(tx, rows.slice(1));
    } else {
      await insertRow(tx, identifier, value, expiresAt);
    }
    return 'sent';
  });
  if (outcome === 'sent') await (deps.sendCode ?? defaultSend)(email, code);
  return outcome;
}

/**
 * Checks a code against the signup's row: the right one deletes the row (`ok`); a wrong one is
 * counted (`wrong`), the fifth ends the signup; an expired code, a signup without a code and one
 * that had five wrong codes accept nothing (`ended`, nothing counted).
 */
export async function checkSignupCode(
  signupId: string,
  code: string,
  deps: Pick<SignupCodeDeps, 'db' | 'now'> = {},
): Promise<SignupCodeCheck> {
  if (!UUID.test(signupId)) return 'ended';
  const db = deps.db ?? authDb();
  const now = deps.now?.() ?? Date.now();
  const identifier = `${CODE_PREFIX}${signupId}`;
  return locked(db, identifier, async (tx): Promise<SignupCodeCheck> => {
    const rows = await rowsOf(tx, identifier);
    const current = rows[0];
    if (!current) return 'ended';
    const stored = parse(current.value);
    if (!stored || stored.attempts >= SIGNUP_CODE_ATTEMPTS) return 'ended';
    if (!(new Date(current.expires_at).getTime() > now)) return 'ended';
    if (/^\d{6}$/.test(code) && sameHash(sha256(code), stored.hash)) {
      await deleteRows(tx, rows);
      return 'ok';
    }
    await updateRow(tx, current.id, { value: `${stored.hash}:${stored.attempts + 1}` });
    return 'wrong';
  });
}

/** Notes that the signup's proven trial was refused: `signup.status` then offers Checkout. */
export async function noteTrialRefused(
  signupId: string,
  deps: Pick<SignupCodeDeps, 'db' | 'now'> = {},
): Promise<void> {
  if (!UUID.test(signupId)) throw new Error('signup code: invalid signup id');
  const db = deps.db ?? authDb();
  const now = deps.now?.() ?? Date.now();
  const identifier = `${REFUSED_PREFIX}${signupId}`;
  await locked(db, identifier, async (tx) => {
    if ((await rowsOf(tx, identifier)).length > 0) return;
    await insertRow(tx, identifier, 'trial_refused', new Date(now + TRIAL_REFUSED_SECONDS * 1000));
  });
}

/** Whether the signup's trial was refused within the last `TRIAL_REFUSED_SECONDS`. */
export async function trialWasRefused(
  signupId: string,
  deps: Pick<SignupCodeDeps, 'db' | 'now'> = {},
): Promise<boolean> {
  if (!UUID.test(signupId)) return false;
  const db = deps.db ?? authDb();
  const now = deps.now?.() ?? Date.now();
  const rows = await rowsOf(db, `${REFUSED_PREFIX}${signupId}`);
  return rows.some((r) => new Date(r.expires_at).getTime() > now);
}

/**
 * The client address of a request as our own proxies wrote it, or null: `clientIp`
 * (`TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER`) without its last resort. An `x-real-ip` no proxy of ours
 * is configured to set is whatever the caller wrote, so on a way that misses the proxies it would give
 * him a fresh count with each made-up address.
 */
export function proxiedClientIp(headers: Headers): string | null {
  const written = new Headers(headers);
  if ((process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase() !== 'x-real-ip') {
    written.delete('x-real-ip');
  }
  return clientIp({ headers: written });
}

/**
 * The hash `signup_mark_trial` counts trials per network address by: hex HMAC-SHA-256 under
 * AUTH_SECRET of the client address our own proxies wrote (`proxiedClientIp`), else of the sign-in
 * library's key of a request without one, so all of those share one count. An IPv6 address counts by
 * its /64 (`addressKey`). The address itself is never stored.
 */
export function clientAddressHash(headers: Headers): string {
  const ip = proxiedClientIp(headers);
  const address = ip === null ? 'no-trusted-ip' : addressKey(ip).toLowerCase();
  return createHmac('sha256', authSecret()).update(address, 'utf8').digest('hex');
}
