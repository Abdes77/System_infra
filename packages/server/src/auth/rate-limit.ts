// Shared rate limits of the sign-in instances (finding F-03 of docs/security/findings.json). The
// library's own limiter keeps its counts in process memory, which is per function instance on the
// host; these counts live in the `verification` table of the instance's schema instead, so every
// instance of the client (or staff) sign-in shares them. One statement counts a request: a row per
// key, its value the count of the current window, reset once the window is over. For schema `auth`
// the statement is the keyed function `platform_api.auth_counter_hit` (F-01).
//
// - `rateLimitStorage(schema, db)` is the library's `rateLimit.customStorage`: the library keys a
//   request as `<client address>|<path>`.
// - `limitCodeRequests(...)` caps the sign-in codes sent to one address, whatever the client
//   address, so an address cannot be mail-bombed nor its codes guessed by repetition. The codes
//   that set a password (`/email-otp/request-password-reset`) share that count (design 2.12).
// - `limitPasswordTries(...)` and `clearPasswordTries(...)` cap the wrong passwords tried for one
//   address (design 2.12): after `PASSWORD_TRIES_PER_ADDRESS.max` in the window, `/sign-in/email`
//   gives the library's own wrong-password answer without checking the password.
import type { SqlRunner } from '@erp/db';
import { APIError } from 'better-auth/api';
import { keyUuid } from './adapter.ts';
import { recordAuthCall } from './keys.ts';

/** The schemas whose `verification` table holds the counts. */
export type RateLimitSchema = 'auth' | 'staff';

export interface RateLimitRule {
  /** The window in seconds. */
  window: number;
  /** The most requests allowed in one window. */
  max: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Whole seconds until the window ends; null when allowed. */
  retryAfter: number | null;
}

export const SEND_CODE_PATH = '/email-otp/send-verification-otp';
/** The route that sends the code a password is set with (design 2.12). */
export const PASSWORD_CODE_PATH = '/email-otp/request-password-reset';
/** The route a password is signed in with. */
export const PASSWORD_SIGN_IN_PATH = '/sign-in/email';
/** The routes whose codes count against `CODES_PER_ADDRESS`: one count for both kinds. */
const CODE_SEND_PATHS: readonly string[] = [SEND_CODE_PATH, PASSWORD_CODE_PATH];
/** The sign-in codes (and the codes that set a password) one address may be sent, from any client address. */
export const CODES_PER_ADDRESS: RateLimitRule = { window: 3600, max: 5 };
/** The password tries one address may have between two right passwords (design 2.12). */
export const PASSWORD_TRIES_PER_ADDRESS: RateLimitRule = { window: 3600, max: 10 };

/**
 * The client addresses that are never counted: the library's fallback for a local run and its
 * key for a request without a usable `x-forwarded-for` (only local runs and the test suites send
 * none; the host always sets it).
 */
const UNCOUNTED = new Set(['127.0.0.1', 'no-trusted-ip']);

/**
 * The count statement of each schema; the schema is a fixed literal, never request text. Schema
 * `auth` is reached only through its keyed function (F-01): `auth_counter_hit` builds the same
 * identifier and id and runs the same upsert. Schema `staff` keeps its SQL (the staff instance).
 */
const COUNT_SQL: Record<RateLimitSchema, string> = {
  auth: 'select count, expires_at from platform_api.auth_counter_hit($1::text, $2::int)',
  staff: countSql('staff'),
};

function countSql(schema: 'staff'): string {
  const table = `${schema}.verification`;
  return `insert into ${table} (id, identifier, value, expires_at)
            values ($1::uuid, $2, '1', now() + make_interval(secs => $3))
          on conflict (id) do update
            set value = case when ${table}.expires_at <= now() then '1'
                             else (${table}.value::int + 1)::text end,
                expires_at = case when ${table}.expires_at <= now() then excluded.expires_at
                                  else ${table}.expires_at end,
                updated_at = now()
          returning value::int as count, expires_at`;
}

/** Counts one request of `key` in the rule's window; allowed while the count is at most `max`. */
export async function countRequest(
  db: SqlRunner,
  schema: RateLimitSchema,
  key: string,
  rule: RateLimitRule,
): Promise<RateLimitDecision> {
  const statement = COUNT_SQL[schema];
  if (!statement) throw new Error(`rate limit: unknown schema "${String(schema)}"`);
  const identifier = `rate-limit:${key}`;
  if (schema === 'auth') recordAuthCall('verification', 'countRequest', 'identifier');
  const params =
    schema === 'auth' ? [key, rule.window] : [keyUuid(identifier), identifier, rule.window];
  const [row] = await db.query<{ count: number; expires_at: Date | string }>(statement, params);
  const count = Number(row?.count ?? Number.POSITIVE_INFINITY);
  const allowed = count <= rule.max;
  if (allowed) return { allowed, retryAfter: null };
  const ends = row ? new Date(row.expires_at).getTime() : Date.now() + rule.window * 1000;
  return { allowed, retryAfter: Math.max(0, Math.ceil((ends - Date.now()) / 1000)) };
}

/**
 * The statement that forgets the count of one key: the counter's row, by the id
 * `auth_counter_hit` derives from its identifier. Schema `auth` through its keyed function.
 */
const FORGET_SQL: Record<RateLimitSchema, string> = {
  auth: 'select 1 from platform_api.auth_verification_delete(array[$1::uuid])',
  staff: 'delete from staff.verification where id = $1::uuid',
};

/** Forgets the count of `key`: the next request starts a new window. */
export async function forgetCount(
  db: SqlRunner,
  schema: RateLimitSchema,
  key: string,
): Promise<void> {
  const statement = FORGET_SQL[schema];
  if (!statement) throw new Error(`rate limit: unknown schema "${String(schema)}"`);
  if (schema === 'auth') recordAuthCall('verification', 'forgetCount', 'id');
  await db.query(statement, [keyUuid(`rate-limit:${key}`)]);
}

/** The library's `rateLimit.customStorage`, counting in `<schema>.verification`. */
export function rateLimitStorage(
  schema: RateLimitSchema,
  db: SqlRunner,
): { consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> } {
  return {
    async consume(key, rule) {
      const address = key.split('|', 1)[0] ?? '';
      if (UNCOUNTED.has(address)) return { allowed: true, retryAfter: null };
      return countRequest(db, schema, key, rule);
    },
  };
}

/** What the before hook reads of the library's endpoint context. */
interface CodeRequestContext {
  path?: string;
  body?: unknown;
  request?: Request | undefined;
  headers?: Headers | undefined;
}

/** The count key of the codes sent to one address (both kinds share it). */
const codeKey = (email: string): string => `otp-email:${email.trim().toLowerCase()}`;

/**
 * Counts one code sent to `email` against `CODES_PER_ADDRESS`, whatever the client address. The
 * sign-in codes, the codes that set a password and the signup codes (./signup-code.ts) share the
 * one key of the address.
 */
export function countCodeRequest(
  db: SqlRunner,
  schema: RateLimitSchema,
  email: string,
): Promise<RateLimitDecision> {
  return countRequest(db, schema, codeKey(email), CODES_PER_ADDRESS);
}

/**
 * The before hook's check of a code request (a sign-in code, or a code that sets a password): a
 * request that came through the host (it carries `x-forwarded-for`) counts against the address it
 * asks a code for, and is refused with 429 above `CODES_PER_ADDRESS`, before the library creates
 * or sends a code. Both kinds count against the one key of the address. An unknown address is
 * counted and answered exactly as a known one.
 */
export async function limitCodeRequests(
  ctx: CodeRequestContext,
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  if (ctx.path === undefined || !CODE_SEND_PATHS.includes(ctx.path)) return;
  const headers = ctx.request?.headers ?? ctx.headers;
  if (!headers?.get('x-forwarded-for')) return;
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  if (typeof email !== 'string') return;
  const decision = await countCodeRequest(db, schema, email);
  if (!decision.allowed) {
    throw new APIError('TOO_MANY_REQUESTS', {
      message: 'too many sign-in codes for this address; try again later',
    });
  }
}

/** The count key of the password tries of one address. */
const passwordKey = (email: string): string => `password-email:${email.trim().toLowerCase()}`;

/** The email a `/sign-in/email` request names, or null for another route or no address. */
function passwordSignInEmail(ctx: CodeRequestContext): string | null {
  if (ctx.path !== PASSWORD_SIGN_IN_PATH) return null;
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email : null;
}

/**
 * The library's answer to a wrong password, an unknown address and an address without a password
 * (library fact L7): the same status and body, so the answer above the limit tells nothing either.
 */
export const wrongPasswordError = (): APIError =>
  new APIError('UNAUTHORIZED', {
    message: 'Invalid email or password',
    code: 'INVALID_EMAIL_OR_PASSWORD',
  });

/**
 * The before hook of `/sign-in/email` (design 2.12): every try counts against the address it
 * names, whatever the client address and whether or not the address is known, in one atomic
 * statement, so parallel tries cannot pass the count. Above `PASSWORD_TRIES_PER_ADDRESS` the
 * library's own wrong-password answer is given without the password being checked. A right
 * password forgets the count (`clearPasswordTries`), so what is counted is the wrong tries since
 * the last right one, within the window that began with the first of them. The emailed code is
 * not affected: a stranger can block a person's password for an hour, never their sign-in.
 */
export async function limitPasswordTries(
  ctx: CodeRequestContext,
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  const email = passwordSignInEmail(ctx);
  if (email === null) return;
  const decision = await countRequest(db, schema, passwordKey(email), PASSWORD_TRIES_PER_ADDRESS);
  if (!decision.allowed) throw wrongPasswordError();
}

/**
 * The after hook of `/sign-in/email`: a try the library did not refuse had the right password;
 * the address's count of tries is forgotten. A refused try stays counted.
 */
export async function clearPasswordTries(
  ctx: CodeRequestContext & { context?: { returned?: unknown } },
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  const email = passwordSignInEmail(ctx);
  if (email === null) return;
  const returned = ctx.context?.returned;
  if (returned === undefined || returned instanceof Error) return;
  await forgetCount(db, schema, passwordKey(email));
}
