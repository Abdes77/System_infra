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
//   address, so an address cannot be mail-bombed nor its codes guessed by repetition.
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
/** The sign-in codes one email address may be sent, from any client address. */
export const CODES_PER_ADDRESS: RateLimitRule = { window: 3600, max: 5 };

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

/**
 * Counts one code sent to `email` against `CODES_PER_ADDRESS`, whatever the client address. The
 * sign-in codes and the signup codes (./signup-code.ts) share the count of an address.
 */
export function countCodeRequest(
  db: SqlRunner,
  schema: RateLimitSchema,
  email: string,
): Promise<RateLimitDecision> {
  return countRequest(db, schema, `otp-email:${email.trim().toLowerCase()}`, CODES_PER_ADDRESS);
}

/**
 * The before hook's check of a code request: a request that came through the host (it carries
 * `x-forwarded-for`) counts against the address it asks a code for, and is refused with 429 above
 * `CODES_PER_ADDRESS`, before the library creates or sends a code.
 */
export async function limitCodeRequests(
  ctx: CodeRequestContext,
  db: SqlRunner,
  schema: RateLimitSchema,
): Promise<void> {
  if (ctx.path !== SEND_CODE_PATH) return;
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
