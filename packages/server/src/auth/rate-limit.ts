// Shared rate limits of the sign-in instances (finding F-03 of docs/security/findings.json). The
// library's own limiter keeps its counts in process memory, which is per function instance on the
// host; these counts live in the `verification` table of the instance's schema instead, so every
// instance of the client (or staff) sign-in shares them. One statement counts a request: a row per
// key, its value the count of the current window, reset once the window is over. For schema `auth`
// the statement is the keyed function `platform_api.auth_counter_hit` (F-01).
//
// - `rateLimitStorage(schema, db)` is the library's `rateLimit.customStorage`: the library keys a
//   request as `<client address>|<path>`. The address is ours, not the library's: it takes
//   `x-forwarded-for` only with exactly one entry, so behind a proxy that appends it found none and
//   nothing was counted. `withClientAddress(request)` hands it `countedAddress` (../network.ts)
//   under a header of our own.
// - `limitCodeRequests(...)` caps the sign-in codes sent to one address, whatever the client
//   address, so an address cannot be mail-bombed nor its codes guessed by repetition. The codes
//   that set a password (`/email-otp/request-password-reset`) share that count (design 2.12).
// - `limitPasswordTries(...)` and `clearPasswordTries(...)` cap the wrong passwords tried for one
//   address (design 2.12): after `PASSWORD_TRIES_PER_ADDRESS.max` in the window, `/sign-in/email`
//   gives the library's own wrong-password answer without checking the password.
// - `limitSessionTries(...)` and `clearSessionTries(...)` cap the wrong passwords and second-step
//   codes tried inside a session, per person.
import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@erp/db';
import { APIError, formCsrfMiddleware } from 'better-auth/api';
import { appDomain, refusalApplies } from '../domain.ts';
import { countedAddress } from '../network.ts';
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

/** What a request without a usable client address is counted by: one count for all of them. */
const NO_CLIENT_ADDRESS = 'no-trusted-ip';
/** The library's keys of a request it was given no address for: development and test, else. */
const UNADDRESSED: ReadonlySet<string> = new Set(['127.0.0.1', NO_CLIENT_ADDRESS]);

/**
 * Whether this process is a local run or a software test, where no proxy names the client and a
 * request without an address is not counted. Never in production, and never on a host that only
 * says or forgot what it is: the app must serve `localhost`, in a test also a reserved `.test` name.
 */
function localRun(): boolean {
  const mode = (process.env.NODE_ENV ?? '').trim().toLowerCase();
  if (mode === 'production' || refusalApplies()) return false;
  const domain = `.${appDomain()}`;
  return domain.endsWith('.localhost') || (mode === 'test' && domain.endsWith('.test'));
}

/**
 * The header both sign-in instances read the client address from (`ipAddressHeaders`). Its name is
 * drawn anew in every process, so a request cannot bring one of its own.
 */
export const CLIENT_ADDRESS_HEADER = `x-erp-client-address-${randomUUID()}`;

/**
 * `request` as the library gets it: with the client address the limits count by, if it has one, and
 * never with a header of that name it brought itself.
 */
export function withClientAddress(request: Request): Request {
  const address = countedAddress(request);
  if (address === null && !request.headers.has(CLIENT_ADDRESS_HEADER)) return request;
  const headers = new Headers(request.headers);
  if (address === null) headers.delete(CLIENT_ADDRESS_HEADER);
  else headers.set(CLIENT_ADDRESS_HEADER, address);
  return new Request(request, { headers });
}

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

/** When this process last said that a hosted request named no client address, per schema. */
const saidAt = new Map<RateLimitSchema, number>();
const SAY_EVERY_MS = 60_000;

/** Says in the log, at most once a minute, that a hosted request was counted without an address. */
function sayNoAddress(schema: RateLimitSchema, path: string): void {
  const now = Date.now();
  const last = saidAt.get(schema);
  if (last !== undefined && now - last < SAY_EVERY_MS && now >= last) return;
  saidAt.set(schema, now);
  console.error(
    `[auth] client_address_missing: ${schema} ${path}: requests without a client address share ` +
      'one count; check TRUSTED_PROXY_HOPS and CLIENT_IP_HEADER',
  );
}

/** The routes a person signs in by, whose shared count would refuse everybody. */
const SIGN_IN_PATHS: readonly string[] = [
  ...CODE_SEND_PATHS,
  '/sign-in/email-otp',
  '/sign-in/email',
];

/**
 * Whether a sign-in request without a usable client address is being counted right now: such
 * requests share one count, so a few of them refuse everybody else who comes without one. Null in
 * a local run, where they are not counted. For the readiness of the client deployment.
 */
export async function signInWithoutAddress(db: SqlRunner): Promise<boolean | null> {
  if (localRun()) return null;
  recordAuthCall('verification', 'signInWithoutAddress', 'id');
  for (const path of SIGN_IN_PATHS) {
    const [row] = await db.query<{ expires_at: string }>(
      `select r->>'expires_at' as expires_at from platform_api.auth_verification_get($1::uuid) r`,
      [keyUuid(`rate-limit:${NO_CLIENT_ADDRESS}|${path}`)],
    );
    if (row && new Date(row.expires_at).getTime() > Date.now()) return true;
  }
  return false;
}

/** The library's `rateLimit.customStorage`, counting in `<schema>.verification`. */
export function rateLimitStorage(
  schema: RateLimitSchema,
  db: SqlRunner,
): { consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> } {
  return {
    async consume(key, rule) {
      const address = key.split('|', 1)[0] ?? '';
      if (!UNADDRESSED.has(address)) return countRequest(db, schema, key, rule);
      if (localRun()) return { allowed: true, retryAfter: null };
      const path = key.slice(address.length + 1);
      sayNoAddress(schema, path);
      const shared = `${NO_CLIENT_ADDRESS}|${path}`;
      return countRequest(db, schema, shared, rule);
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
 * True for a request of the code route whose kind of code neither instance mails. The before hooks
 * answer it as the library would (200) without the library: it would mail nothing but store a code,
 * over the one that sets a password when that is the kind asked for.
 */
export function unmailedCodeRequest(ctx: CodeRequestContext): boolean {
  const type = (ctx.body as { type?: unknown } | undefined)?.type;
  return (
    ctx.path === SEND_CODE_PATH && (type === 'email-verification' || type === 'forget-password')
  );
}

/**
 * The address a code request may mail a code to, or null for a request that certainly mails none:
 * the code route mails sign-in codes only, and the library refuses an address with blanks around
 * it, which `codeKey` would count as the address inside.
 */
function codeRequestEmail(ctx: CodeRequestContext): string | null {
  if (ctx.path === undefined || !CODE_SEND_PATHS.includes(ctx.path)) return null;
  const { email, type } = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
  if (ctx.path === SEND_CODE_PATH && type !== 'sign-in') return null;
  return typeof email === 'string' && email === email.trim() ? email : null;
}

/**
 * The before hook's check of a code request (a sign-in code, or a code that sets a password): it
 * counts against the address it asks a code for, and is refused with 429 above
 * `CODES_PER_ADDRESS`, before the library creates or sends a code. Both kinds count against the one
 * key of the address. An unknown address is counted and answered exactly as a known one. A request
 * that mails nothing whatever the address (`codeRequestEmail`) is not counted: it would use up the
 * codes of the person it names. Nor is one the library refuses for the page it comes from: the code
 * route checks that after this hook, so the same check runs here first. Nor is one of a local run
 * that carries no `x-forwarded-for`.
 */
export async function limitCodeRequests(
  ctx: CodeRequestContext,
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  const email = codeRequestEmail(ctx);
  if (email === null) return;
  if (ctx.path === SEND_CODE_PATH) await formCsrfMiddleware(ctx as never);
  const headers = ctx.request?.headers ?? ctx.headers;
  if (!headers?.get('x-forwarded-for') && localRun()) return;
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
 * not affected: tries of a password never use up a person's codes. (Codes a stranger asks for do:
 * five an hour, each of them mailed; docs/THREAT_MODEL.md.)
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

/** The wrong passwords, and the wrong codes, one person's sessions may try between two right ones. */
export const SESSION_TRIES_PER_PERSON: RateLimitRule = { window: 3600, max: 10 };

/** The routes that ask for the current password inside a session, of a person who has one. */
const SESSION_PASSWORD_PATHS: readonly string[] = [
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/generate-backup-codes',
];
/** The routes that check a second-step code; at a sign-in the library counts, in a session it does not. */
const SESSION_CODE_PATHS: readonly string[] = [
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
];

/** What a request inside a session tries to guess, or null when it carries no such value. */
function sessionTryKind(ctx: CodeRequestContext): 'password' | 'code' | null {
  if (ctx.path === undefined) return null;
  const { password, code } = (ctx.body ?? {}) as { password?: unknown; code?: unknown };
  if (SESSION_PASSWORD_PATHS.includes(ctx.path)) return password ? 'password' : null;
  return SESSION_CODE_PATHS.includes(ctx.path) && code ? 'code' : null;
}

/**
 * The before hook's count of the passwords and second-step codes tried inside a session, per
 * person, whatever the client address: above `SESSION_TRIES_PER_PERSON` 429, before anything is
 * checked. `sessionUser` finds the person of the request's session; without one nothing is counted
 * here (the library refuses, or counts the tries of its own sign-in step). The counts are not the one
 * of the password sign-in, which a stranger can use up: only who holds a session of the person can
 * reach these, so nobody else can keep the person from their authenticator.
 */
export async function limitSessionTries(
  ctx: CodeRequestContext,
  db: SqlRunner,
  schema: RateLimitSchema,
  sessionUser: () => Promise<string | null>,
): Promise<void> {
  const kind = sessionTryKind(ctx);
  if (kind === null) return;
  const userId = await sessionUser();
  if (userId === null) return;
  const key = `session-${kind}:${userId}`;
  const decision = await countRequest(db, schema, key, SESSION_TRIES_PER_PERSON);
  if (!decision.allowed) {
    throw new APIError('TOO_MANY_REQUESTS', { message: 'too many wrong tries; try again later' });
  }
}

/** The after hook: a try the library did not refuse was right; the person's count is forgotten. */
export async function clearSessionTries(
  ctx: CodeRequestContext & {
    context?: { returned?: unknown; session?: { user?: { id?: string } } | null };
  },
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  const kind = sessionTryKind(ctx);
  const userId = ctx.context?.session?.user?.id;
  const returned = ctx.context?.returned;
  if (kind === null || !userId || returned === undefined || returned instanceof Error) return;
  await forgetCount(db, schema, `session-${kind}:${userId}`);
}
