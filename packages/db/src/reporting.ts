// The reporting copy of a tenant database (design part-32 2.13, docs/contracts/tenancy.md §4.1):
// whether it may serve a read of `getTenantDb(..., { copy: 'reporting' })` now, and up to when its
// data reaches. A copy is used only once it is proven to be that very database seen as
// `erp_client`; its state is measured on the database itself and on the copy and kept 10 s.
// Nothing here sets a tenant, and no result, error or log holds a URL. A read that falls back to the
// database itself writes `reporting.fallback`, at most once per 10 s per database id.
import postgres from 'postgres';
import type { Env } from './env.ts';
import { loadReportingUrls, positiveIntegerOr } from './env.ts';
import { JSON_TYPES } from './json-types.ts';
import { answerWithin } from './no-answer.ts';
import { unsafeReason } from './role-check.ts';
import { guardRegion, reportingStatement } from './tenant-db.ts';

export const REPORTING_MAX_LAG_SECONDS_DEFAULT = 300;
export const REPORTING_STATEMENT_TIMEOUT_MS_DEFAULT = 30_000;
/** How long one state is kept, per process, database id and URL. */
const STATE_CACHE_MS = 10_000;
/** A check slower than this gives `reason: 'error'`. */
const CHECK_LIMIT_MS = 2_000;
/**
 * How long one proof of a copy's identity may take. It goes on after the check that began it gave
 * up, so that a slow one is still of use to the next check; one without an answer is given up here,
 * else every later check would wait for it as long as the process lives.
 */
const PROOF_LIMIT_MS = 5_000;
/** The least time between two `reporting.fallback` lines of one database id. */
const FALLBACK_LOG_MS = 10_000;

export interface ReportingState {
  usable: boolean;
  /** Seconds the copy is behind the database itself; null when not known. */
  lagSeconds: number | null;
  /** Up to when the copy's data reaches (the time of the check when that is not known). */
  asOf: Date;
  reason?: 'not_configured' | 'lag' | 'error';
}
export type ReportingProbe = (databaseId: string) => ReportingState | Promise<ReportingState>;

let testProbe: ReportingProbe | null = null;
const states = new Map<string, { at: number; state: Promise<ReportingState> }>();
/** Whether a URL is the copy of its database, per database id and URL, for the process. */
const identities = new Map<string, Promise<boolean>>();
/** When the last `reporting.fallback` line of a database id was written (ms since the epoch). */
const fallbackLogged = new Map<string, number>();

/**
 * Test seam (`@erp/db/testing`): `probe` replaces the measurement of the copy's lag (the identity
 * of the copy is still proven); null restores it. Any call (null too) empties the cache of states
 * and resets the limiter of the `reporting.fallback` line, so each test case starts clean without
 * fake timers.
 */
export function setReportingProbeForTests(probe: ReportingProbe | null): void {
  testProbe = probe;
  states.clear();
  fallbackLogged.clear();
}

/**
 * Internal to tenant-db.ts: writes `reporting.fallback {"databaseId":"<id>","reason":"<reason>"}`
 * (the event, a space, one JSON object, the form of `logTransaction`) for a read of the copy of
 * `databaseId` that runs on the database itself, at most once per 10 s per database id. Nothing
 * else goes in it: no URL, no SQL, no tenant.
 */
export function logReportingFallback(databaseId: string, reason: 'lag' | 'error'): void {
  const id = databaseId.toLowerCase();
  const now = Date.now();
  const last = fallbackLogged.get(id);
  if (last !== undefined && now - last < FALLBACK_LOG_MS) return;
  fallbackLogged.set(id, now);
  console.warn(`reporting.fallback ${JSON.stringify({ databaseId: id, reason })}`);
}

/**
 * Internal to tenant-db.ts: forgets the kept state of every reporting URL of `databaseId`, so the
 * next `reportingState` checks the copy again (after a read on it lost its connection).
 */
export function dropReportingState(databaseId: string): void {
  const prefix = `${databaseId.toLowerCase()}\n`;
  for (const key of [...states.keys()]) {
    if (key.startsWith(prefix)) states.delete(key);
  }
}

/** `REPORTING_STATEMENT_TIMEOUT_MS` read at call time: a positive integer, else 30 s. */
export function reportingStatementTimeoutMs(): number {
  return positiveIntegerOr(
    process.env.REPORTING_STATEMENT_TIMEOUT_MS,
    REPORTING_STATEMENT_TIMEOUT_MS_DEFAULT,
  );
}

/** `REPORTING_MAX_LAG_SECONDS` read at call time: a positive integer, else 300. */
function maxLagSeconds(): number {
  return positiveIntegerOr(
    process.env.REPORTING_MAX_LAG_SECONDS,
    REPORTING_MAX_LAG_SECONDS_DEFAULT,
  );
}

const unusable = (reason: NonNullable<ReportingState['reason']>): ReportingState => ({
  usable: false,
  lagSeconds: null,
  asOf: new Date(),
  reason,
});

const SQLSTATE_NOT_READABLE = new Set(['42501', '42883']);

type Ask = (
  text: string,
  params?: readonly unknown[],
) => Promise<readonly Record<string, unknown>[]>;

/**
 * What `work` finds out with one way to ask each side, or NoAnswerError after `limitMs`. The copy is
 * asked on a connection of its own, closed at the end: a copy that goes silent keeps none of a
 * pool's, where each question without an answer would hold one more.
 */
async function askBoth<T>(
  databaseId: string,
  url: string,
  env: Env | undefined,
  limitMs: number,
  work: (askMain: Ask, askCopy: Ask) => Promise<T>,
): Promise<T> {
  const own = postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });
  try {
    return await answerWithin(
      limitMs,
      work(
        (text, params) => reportingStatement(databaseId, env, null, text, params),
        (text, params) => reportingStatement(databaseId, env, url, text, params, own),
      ),
    );
  } finally {
    own.end({ timeout: 0 }).catch(() => {});
  }
}

/** The cluster's `system_identifier`, or null when the role may not read it. */
async function systemIdOf(ask: Ask) {
  try {
    const [row] = await ask('select system_identifier::text as id from pg_control_system()');
    return typeof row?.id === 'string' ? row.id : null;
  } catch (error) {
    if (SQLSTATE_NOT_READABLE.has(String((error as { code?: unknown }).code))) return null;
    throw error;
  }
}

const FACTS = 'select current_user::text as user_name, current_database()::text as database_name';

/**
 * Whether `url` connects to the database `databaseId` itself (or a copy of it) as the user of its
 * `erp_client` URL, and that role is safe (tenancy.md §4.3): the role-safety check, the same user
 * and database name, and the same cluster identifier (or one neither side may read).
 */
async function proveIdentity(url: string, askMain: Ask, askCopy: Ask) {
  if ((await unsafeReason(url, 'client', PROOF_LIMIT_MS)) !== null) return false;
  const [main] = await askMain(FACTS);
  const [copy] = await askCopy(FACTS);
  if (!main || !copy) return false;
  if (main.user_name !== copy.user_name || main.database_name !== copy.database_name) return false;
  const [mainId, copyId] = await Promise.all([systemIdOf(askMain), systemIdOf(askCopy)]);
  // The same identifier, or neither side may read it (then the facts above are all there is). A
  // copy has the catalog of its database, so the role reads the identifier on both or on neither:
  // one side alone that may not is another cluster.
  return mainId === copyId;
}

/** The proof of `proveIdentity`, kept for the process once it answered; a failure or no answer is not kept. */
function identityOf(databaseId: string, url: string, env: Env | undefined): Promise<boolean> {
  const key = `${databaseId}\n${url}`;
  let pending = identities.get(key);
  if (!pending) {
    const started = askBoth(databaseId, url, env, PROOF_LIMIT_MS, (askMain, askCopy) =>
      proveIdentity(url, askMain, askCopy),
    );
    identities.set(key, started);
    started.catch(() => {
      if (identities.get(key) === started) identities.delete(key);
    });
    pending = started;
  }
  return pending;
}

/**
 * What tells one running server from another: the moment its postmaster started (as a number, so
 * the session's time zone plays no part).
 */
const SERVER = 'select extract(epoch from pg_postmaster_start_time())::text as server';

/**
 * Whether the copy is on the very server of the database itself. Asked only about a
 * server that is not in recovery, so a standby never needs the function; a side that cannot answer
 * rejects, which is `reason: 'error'`.
 */
async function sameServer(askMain: Ask, askCopy: Ask) {
  const [[main], [copy]] = await Promise.all([askMain(SERVER), askCopy(SERVER)]);
  return typeof main?.server === 'string' && main.server === copy?.server;
}

const asDate = (value: unknown): Date | null => {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** How far the copy is behind the database itself. May reject. */
async function measureLag(askMain: Ask, askCopy: Ask): Promise<ReportingState> {
  const checkedAt = new Date();
  const [primary] = await askMain('select pg_current_wal_lsn()::text as lsn');
  if (typeof primary?.lsn !== 'string') return unusable('error');
  const [copy] = await askCopy(
    `select pg_is_in_recovery() as recovery,
            pg_last_wal_replay_lsn() >= $1::pg_lsn as caught_up,
            pg_last_xact_replay_timestamp() as replayed_at`,
    [primary.lsn],
  );
  if (!copy) return unusable('error');
  if (copy.recovery !== true) {
    // Not in recovery: nothing replays there, so it has the database's data only when it is the
    // database itself, seen through another URL (the local stand-in). Any other server (a standby
    // that was promoted, a branch or a restored clone, which pass the proof of identity) stopped
    // following the database and is never used.
    if (!(await sameServer(askMain, askCopy))) return unusable('error');
    return { usable: true, lagSeconds: 0, asOf: new Date() };
  }
  if (copy.caught_up === true) return { usable: true, lagSeconds: 0, asOf: checkedAt };
  const replayedAt = asDate(copy.replayed_at);
  if (!replayedAt) return unusable('lag');
  const lagSeconds = Math.max(0, (Date.now() - replayedAt.getTime()) / 1000);
  return { usable: true, lagSeconds, asOf: replayedAt };
}

/** The state of the copy at `url`: its identity first, then its lag. May reject. */
async function checkCopy(
  databaseId: string,
  url: string,
  env: Env | undefined,
): Promise<ReportingState> {
  if (!(await identityOf(databaseId, url, env))) return unusable('error');
  const state = testProbe
    ? { ...(await testProbe(databaseId)) }
    : await askBoth(databaseId, url, env, CHECK_LIMIT_MS, measureLag);
  const { lagSeconds, asOf } = state;
  return lagSeconds !== null && lagSeconds > maxLagSeconds()
    ? { usable: false, lagSeconds, asOf, reason: 'lag' }
    : state;
}

/** `check` within the time limit: a rejection or a late answer is `reason: 'error'`. */
function withinLimit(check: Promise<ReportingState>): Promise<ReportingState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ReportingState>((resolve) => {
    timer = setTimeout(() => resolve(unusable('error')), CHECK_LIMIT_MS);
  });
  return Promise.race([check.catch(() => unusable('error')), late]).finally(() =>
    clearTimeout(timer),
  );
}

/**
 * Internal to tenant-db.ts: the state of the reporting copy of `databaseId` and the URL it was
 * found for, so a read uses exactly the copy that was checked. Never rejects.
 */
export async function reportingRoute(
  databaseId: string,
  env?: Env,
): Promise<{ state: ReportingState; url: string | null }> {
  try {
    const id = databaseId.toLowerCase();
    const url = loadReportingUrls(env ?? process.env)[id];
    if (!url) return { state: unusable('not_configured'), url: null };
    // Before the kept state and before any connection: the copy of a database another region
    // serves is no copy for this deployment (design part-31 2.18), so it is `error` here.
    await guardRegion(id, 'client', env);
    const key = `${id}\n${url}`;
    const now = Date.now();
    let entry = states.get(key);
    if (!entry || now - entry.at >= STATE_CACHE_MS) {
      entry = { at: now, state: withinLimit(checkCopy(id, url, env)) };
      states.set(key, entry);
    }
    const state = await entry.state;
    return { state: { ...state, asOf: new Date(state.asOf.getTime()) }, url };
  } catch {
    return { state: unusable('error'), url: null };
  }
}

/**
 * Whether the reporting copy of the tenant database `databaseId` can serve reads now
 * (design part-32 2.13). Never rejects: no variable is `not_configured`; a copy that is not proven
 * to be that database as `erp_client`, a server that is not in recovery and is not the database
 * itself (it follows nothing), a database another region serves, any error, a refused connection or
 * a check slower than 2 s is `error`; a copy more than `REPORTING_MAX_LAG_SECONDS` behind, or behind with no replay time, is
 * `lag`. Kept 10 s per process, database id and URL.
 */
export async function reportingState(databaseId: string, env?: Env): Promise<ReportingState> {
  return (await reportingRoute(databaseId, env)).state;
}
