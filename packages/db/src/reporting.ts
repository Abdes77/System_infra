// The reporting copy of a tenant database (design part-32 2.13, docs/contracts/tenancy.md §4.1):
// whether it may serve a read of `getTenantDb(..., { copy: 'reporting' })` now, and up to when its
// data reaches. A copy is used only once it is proven to be that very database seen as
// `erp_client`; its state is measured on the database itself and on the copy and kept 10 s.
// A database moves to its standby without a restart (TS7CS09a), and the copy of a lost primary goes
// on answering, frozen: so the proof belongs to the address the database itself answered from, is
// made again after 60 s, and every statement of one check on the database itself must come from that
// one address (TS7CS09c).
// Nothing here sets a tenant, and no result, error or log holds a URL. A read that falls back to the
// database itself writes `reporting.fallback`, at most once per 10 s per database id.
import { refusedConnect } from './connection-failure.ts';
import type { Row } from './contract.ts';
import type { Env } from './env.ts';
import { loadReportingUrls, positiveIntegerOr } from './env.ts';
import { answerWithin } from './no-answer.ts';
import { unsafeReason } from './role-check.ts';
import { guardRegion, reportingStatement, withReportingConnection } from './tenant-db.ts';

export const REPORTING_MAX_LAG_SECONDS_DEFAULT = 300;
export const REPORTING_STATEMENT_TIMEOUT_MS_DEFAULT = 30_000;
/** How long one state is kept, per process, database id and URL. */
const STATE_CACHE_MS = 10_000;
/** How long the proof of a copy is kept, a refusal too: a server is exchanged behind an address. */
const PROOF_CACHE_MS = 60_000;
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

/** What is kept per copy: the database id (lower case) and the copy's URL. */
const keyOf = (databaseId: string, url: string): string => `${databaseId}\n${url}`;

let testProbe: ReportingProbe | null = null;
let clock: () => number = () => Date.now();

/** Replaces the clock proofs and states age by; without an argument the wall clock again (tests). */
export function setReportingClock(now?: () => number): void {
  clock = now ?? (() => Date.now());
}

/** Whether something kept since `at` is younger than `ms`; never when the clock went back. */
const isFresh = (at: number, ms: number): boolean => {
  const age = clock() - at;
  return age >= 0 && age < ms;
};

const states = new Map<string, { at: number; state: Promise<ReportingState> }>();
/**
 * Whether a URL is the copy of its database, per database id and URL: the last proof, when it was
 * begun and the address of the database itself it was made with. It holds for that address only.
 */
const identities = new Map<string, { at: number; address: string; proof: Promise<boolean> }>();
/**
 * The address of the database itself the weak proof of a copy (no side may read the cluster
 * identifier) holds for, per database id and URL, for the process: the first one a check of the
 * copy met, later the last one a full proof was made with. At any other address nothing tells the
 * copy of the database from a copy of the one it replaced.
 */
const weakProofAddresses = new Map<string, string>();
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

/**
 * Internal to tenant-db.ts: the kept state of every reporting URL of `databaseId` is `error` from
 * now on, for its 10 s, because the copy refused the role a connection. Not only forgotten: connections that
 * were open before a fence still answer a check.
 */
export function failReportingState(databaseId: string): void {
  const prefix = `${databaseId.toLowerCase()}\n`;
  for (const key of [...states.keys()]) {
    if (key.startsWith(prefix)) {
      states.set(key, { at: clock(), state: Promise.resolve(unusable('error')) });
    }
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

/** Asks one side one fixed statement and gives its rows. */
type Ask = (text: string, params?: readonly unknown[]) => Promise<readonly Row[]>;

/**
 * Asks the database `databaseId` itself, and only at `address`: an answer or an error from any other
 * address rejects, because the credential was replaced in the middle of the check.
 */
const askItself =
  (databaseId: string, env: Env | undefined, address: string): Ask =>
  async (text, params) => {
    let answeredAt: string | undefined;
    const from = (at: string): void => {
      answeredAt = at;
    };
    const answer = await reportingStatement(databaseId, env, null, text, params, { from }).then(
      (rows) => ({ rows }),
      (error: unknown) => ({ error }),
    );
    if (answeredAt !== address) {
      throw new Error('the database itself moved while its copy was checked');
    }
    if ('error' in answer) throw answer.error;
    return answer.rows;
  };

const SQLSTATE_NOT_READABLE = new Set(['42501', '42883']);

/**
 * What `work` finds out with one way to ask each side, or NoAnswerError after `limitMs`. The
 * database itself is asked at `address` only (`askItself`). The copy is asked on a connection of its
 * own, closed at the end: a copy that goes silent keeps none of a pool's, where each question without
 * an answer would hold one more.
 */
async function askBoth<T>(
  databaseId: string,
  url: string,
  env: Env | undefined,
  address: string,
  limitMs: number,
  work: (itself: Ask, theCopy: Ask) => Promise<T>,
): Promise<T> {
  return withReportingConnection(url, (own) =>
    answerWithin(
      limitMs,
      work(askItself(databaseId, env, address), (text, params) =>
        reportingStatement(databaseId, env, url, text, params, { own }),
      ),
    ),
  );
}

/** The cluster's `system_identifier`, or null when the role may not read it. */
async function systemIdOf(ask: Ask): Promise<string | null> {
  try {
    const [row] = await ask('select system_identifier::text as id from pg_control_system()');
    return typeof row?.id === 'string' ? row.id : null;
  } catch (error) {
    // A refused connection has the code 42501 too, and says nothing about the function.
    if (refusedConnect(error)) throw error;
    if (SQLSTATE_NOT_READABLE.has(String((error as { code?: unknown }).code))) return null;
    throw error;
  }
}

const FACTS = 'select current_user::text as user_name, current_database()::text as database_name';

/**
 * Whether `url` connects to the database `databaseId` itself, which answers at `address`, or to a
 * copy of it, as the user of its `erp_client` URL, and that role is safe (tenancy.md §4.3): the
 * role-safety check, the same user and database name, and the same cluster identifier. When neither
 * side may read the identifier, the facts before it are all there is: that weak proof holds only at
 * the address `weakProofAddresses` keeps.
 */
async function proveIdentity(
  databaseId: string,
  url: string,
  address: string,
  itself: Ask,
  theCopy: Ask,
): Promise<boolean> {
  if ((await unsafeReason(url, 'client', PROOF_LIMIT_MS)) !== null) return false;
  const [main] = await itself(FACTS);
  const [copy] = await theCopy(FACTS);
  if (!main || !copy) return false;
  if (main.user_name !== copy.user_name || main.database_name !== copy.database_name) return false;
  const [mainId, copyId] = await Promise.all([systemIdOf(itself), systemIdOf(theCopy)]);
  const key = keyOf(databaseId, url);
  // A copy has the catalog of its database, so the role reads the identifier on both or on neither:
  // one side alone that may not is another cluster.
  if (mainId === null && copyId === null) return weakProofAddresses.get(key) === address;
  if (mainId !== copyId) return false;
  weakProofAddresses.set(key, address);
  return true;
}

/**
 * The proof of `proveIdentity` for the database itself at `address`: kept 60 s once it answered,
 * a refusal too, and never used for another address; a failure or no answer is not kept.
 */
function identityOf(
  databaseId: string,
  url: string,
  env: Env | undefined,
  address: string,
): Promise<boolean> {
  const key = keyOf(databaseId, url);
  const kept = identities.get(key);
  if (kept && kept.address === address && isFresh(kept.at, PROOF_CACHE_MS)) return kept.proof;
  const proof = askBoth(databaseId, url, env, address, PROOF_LIMIT_MS, (itself, theCopy) =>
    proveIdentity(databaseId, url, address, itself, theCopy),
  );
  identities.set(key, { at: clock(), address, proof });
  proof.catch(() => {
    if (identities.get(key)?.proof === proof) identities.delete(key);
  });
  return proof;
}

/**
 * What tells one running server from another: the moment its postmaster started (as a number, so
 * the session's time zone plays no part).
 */
const SERVER = 'select extract(epoch from pg_postmaster_start_time())::text as server';

/**
 * Whether the copy is on the very server of the database itself. Asked only about a server that is
 * not in recovery, so a standby never needs the function; a side that cannot answer rejects, which
 * is `reason: 'error'`.
 */
async function sameServer(itself: Ask, theCopy: Ask): Promise<boolean> {
  const [[main], [copy]] = await Promise.all([itself(SERVER), theCopy(SERVER)]);
  return typeof main?.server === 'string' && main.server === copy?.server;
}

const asDate = (value: unknown): Date | null => {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** How far the copy is behind `lsn`, where the database itself was at `checkedAt`. May reject. */
async function measureLag(
  itself: Ask,
  theCopy: Ask,
  lsn: string,
  checkedAt: Date,
): Promise<ReportingState> {
  const [copy] = await theCopy(
    `select pg_is_in_recovery() as recovery,
            pg_last_wal_replay_lsn() >= $1::pg_lsn as caught_up,
            pg_last_xact_replay_timestamp() as replayed_at`,
    [lsn],
  );
  if (!copy) return unusable('error');
  if (copy.recovery !== true) {
    // Not in recovery: nothing replays there, so it has the database's data only when it is the
    // database itself, seen through another URL (the local stand-in). Any other server (a standby
    // that was promoted, a branch or a restored clone, which pass the proof of identity) stopped
    // following the database and is never used.
    if (!(await sameServer(itself, theCopy))) return unusable('error');
    return { usable: true, lagSeconds: 0, asOf: new Date() };
  }
  if (copy.caught_up === true) return { usable: true, lagSeconds: 0, asOf: checkedAt };
  const replayedAt = asDate(copy.replayed_at);
  if (!replayedAt) return unusable('lag');
  const lagSeconds = Math.max(0, (Date.now() - replayedAt.getTime()) / 1000);
  if (lagSeconds > maxLagSeconds()) {
    return { usable: false, lagSeconds, asOf: replayedAt, reason: 'lag' };
  }
  return { usable: true, lagSeconds, asOf: replayedAt };
}

/**
 * The state of the copy at `url`: where the database itself answers and its log position there, the
 * copy's identity for that address, then the copy's lag behind that position. May reject.
 */
async function checkCopy(
  databaseId: string,
  url: string,
  env: Env | undefined,
): Promise<ReportingState> {
  const checkedAt = new Date();
  // The position comes before the proof: it tells the address the proof must be made with.
  let address: string | undefined;
  const from = (at: string): void => {
    address = at;
  };
  const [primary] = await answerWithin(
    CHECK_LIMIT_MS,
    reportingStatement(databaseId, env, null, 'select pg_current_wal_lsn()::text as lsn', [], {
      from,
    }),
  );
  if (address === undefined) return unusable('error');
  const key = keyOf(databaseId, url);
  if (!weakProofAddresses.has(key)) weakProofAddresses.set(key, address);
  if (!(await identityOf(databaseId, url, env, address))) return unusable('error');
  if (testProbe) return { ...(await testProbe(databaseId)) };
  const lsn = primary?.lsn;
  if (typeof lsn !== 'string') return unusable('error');
  return askBoth(databaseId, url, env, address, CHECK_LIMIT_MS, (itself, theCopy) =>
    measureLag(itself, theCopy, lsn, checkedAt),
  );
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
    const key = keyOf(id, url);
    let entry = states.get(key);
    if (!entry || !isFresh(entry.at, STATE_CACHE_MS)) {
      entry = { at: clock(), state: withinLimit(checkCopy(id, url, env)) };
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
 * itself (it follows nothing), a database that moved during the check or that another region
 * serves, any error, a refused connection or a check slower than 2 s is `error`; a copy more than
 * `REPORTING_MAX_LAG_SECONDS` behind, or behind with no replay time, is `lag`. Kept 10 s per
 * process, database id and URL.
 */
export async function reportingState(databaseId: string, env?: Env): Promise<ReportingState> {
  return (await reportingRoute(databaseId, env)).state;
}
